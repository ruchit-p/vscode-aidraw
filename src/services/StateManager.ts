import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { PageData, CanvasState, CanvasImage } from '../types';

/**
 * Centralized state management for canvas data
 * Handles caching, persistence, and retrieval
 */
export class StateManager {
  private static instance: StateManager;
  
  private readonly dataDir: string;
  private readonly stateFile = 'canvas-state.json';
  private readonly imageDir = 'images';
  
  private memoryCache: Map<string, PageData> = new Map();
  private currentPageId: string = 'page:page';
  private globalSnapshot: any | null = null;
  
  private writeTimer: NodeJS.Timeout | null = null;
  private readonly WRITE_DELAY = 100; // Faster writes for MCP sync
  private readonly CACHE_TTL = 60000; // 1 minute
  private readonly MAX_CACHE_SIZE = 10;
  
  private static extensionPath: string | null = null;
  
  private constructor() {
    // Priority order for finding .tldraw directory:
    // 1. Extension path (primary location for consistency)
    // 2. Environment variable override (if explicitly set)
    // 3. Temp directory (fallback)
    
    if (StateManager.extensionPath) {
      this.dataDir = path.join(StateManager.extensionPath, '.tldraw');
      console.log('[StateManager] Using extension directory:', this.dataDir);
    } else if (process.env.AIDRAW_EXTENSION_PATH) {
      // Allow environment variable override for MCP server
      this.dataDir = path.join(process.env.AIDRAW_EXTENSION_PATH, '.tldraw');
      console.log('[StateManager] Using extension path from environment:', this.dataDir);
    } else {
      // Fallback for MCP server when extension path not available
      this.dataDir = path.join(os.tmpdir(), 'aidraw-data');
      console.log('[StateManager] Using temp directory (fallback):', this.dataDir);
    }
    this.initializeStorage();
    this.loadFromDisk();
  }
  
  public static setExtensionPath(extensionPath: string): void {
    StateManager.extensionPath = extensionPath;
  }
  
  public static getInstance(): StateManager {
    if (!StateManager.instance) {
      StateManager.instance = new StateManager();
    }
    return StateManager.instance;
  }
  
  public static resetInstance(): void {
    if (StateManager.instance) {
      // Clear any pending writes
      if (StateManager.instance.writeTimer) {
        clearTimeout(StateManager.instance.writeTimer);
      }
      StateManager.instance = null as any;
    }
  }
  
  private initializeStorage(): void {
    // Create directories if they don't exist
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    
    const imagePath = path.join(this.dataDir, this.imageDir);
    if (!fs.existsSync(imagePath)) {
      fs.mkdirSync(imagePath, { recursive: true });
    }
  }
  
  /**
   * Update or create page data
   */
  public async updatePage(pageId: string, data: Partial<PageData>): Promise<void> {
    const existing = this.memoryCache.get(pageId) || this.createEmptyPage(pageId);
    
    const updated: PageData = {
      ...existing,
      ...data,
      pageId,
      lastModified: Date.now()
    };
    
    this.memoryCache.set(pageId, updated);
    
    // Save image separately if provided
    if (data.image?.png) {
      await this.saveImage(pageId, data.image.png);
    }
    
    this.cleanupCache();
    this.scheduleSave();
  }
  
  /**
   * Get page data
   */
  public async getPage(pageId: string): Promise<PageData | null> {
    // Always reload from disk for MCP server queries
    await this.loadFromDisk();
    
    // Check memory cache
    const cached = this.memoryCache.get(pageId);
    if (cached) {
      console.log(`[StateManager] Found page ${pageId} with ${cached.shapeCount} shapes`);
      return cached;
    }
    
    console.log(`[StateManager] Page ${pageId} not found in cache`);
    return null;
  }
  
  /**
   * Get all pages
   */
  public getAllPages(): PageData[] {
    // Always reload from disk for MCP server queries
    this.loadFromDisk().catch(err => console.error('[StateManager] Error loading from disk:', err));
    
    const pages = Array.from(this.memoryCache.values());
    console.log(`[StateManager] Returning ${pages.length} pages from cache`);
    return pages;
  }
  
  /**
   * Update global snapshot
   */
  public async updateSnapshot(snapshot: any, currentPageId?: string): Promise<void> {
    this.globalSnapshot = snapshot;
    
    if (currentPageId) {
      this.currentPageId = currentPageId;
    }
    
    // Extract page information from snapshot
    if (snapshot?.store) {
      this.extractPagesFromSnapshot(snapshot.store);
    }
    
    this.scheduleSave();
  }
  
  /**
   * Get current page ID
   */
  public getCurrentPageId(): string {
    return this.currentPageId;
  }
  
  /**
   * Set current page ID
   */
  public setCurrentPageId(pageId: string): void {
    this.currentPageId = pageId;
    this.scheduleSave();
  }
  
  /**
   * Get global snapshot
   */
  public getSnapshot(): any | null {
    return this.globalSnapshot;
  }
  
  /**
   * Save image for a page
   */
  private async saveImage(pageId: string, base64Data: string): Promise<void> {
    const imagePath = path.join(this.dataDir, this.imageDir, `${pageId.replace(':', '_')}.png`);
    
    // Remove data URI prefix
    let imageData = base64Data;
    if (imageData.startsWith('data:')) {
      const commaIndex = imageData.indexOf(',');
      if (commaIndex !== -1) {
        imageData = imageData.substring(commaIndex + 1);
      }
    }
    
    await fs.promises.writeFile(imagePath, imageData, 'base64');
  }
  
  /**
   * Load image for a page
   */
  private async loadImage(pageId: string): Promise<string | null> {
    const imagePath = path.join(this.dataDir, this.imageDir, `${pageId.replace(':', '_')}.png`);
    
    try {
      if (fs.existsSync(imagePath)) {
        const data = await fs.promises.readFile(imagePath, 'base64');
        return `data:image/png;base64,${data}`;
      }
    } catch (error) {
      console.error(`Failed to load image for ${pageId}:`, error);
    }
    
    return null;
  }
  
  /**
   * Extract pages from snapshot store
   */
  private extractPagesFromSnapshot(store: Record<string, any>): void {
    const pages = Object.entries(store).filter(
      ([key, value]) => key.startsWith('page:') && value.typeName === 'page'
    );
    
    console.log(`[StateManager] Extracting ${pages.length} pages from snapshot`);
    
    for (const [pageId] of pages) {
      const shapes = Object.entries(store).filter(
        ([key, value]) => key.startsWith('shape:') && value.parentId === pageId
      );
      
      const textContent: string[] = [];
      shapes.forEach(([, shape]) => {
        if (shape?.props?.text) textContent.push(shape.props.text);
        if (shape?.props?.label) textContent.push(shape.props.label);
        if (shape?.props?.w === 'text' && shape?.props?.content) {
          textContent.push(shape.props.content);
        }
      });
      
      const existing = this.memoryCache.get(pageId);
      
      console.log(`[StateManager] Page ${pageId}: ${shapes.length} shapes, ${textContent.length} text items`);
      
      this.updatePage(pageId, {
        shapes: shapes.map(([, shape]) => shape),
        shapeCount: shapes.length,
        textContent,
        extractedText: textContent.join(' ') || 
          (shapes.length > 0 ? 'Visual content' : 'Empty page'),
        image: existing?.image // Preserve existing image
      });
    }
  }
  
  /**
   * Check if data is fresh
   */
  private isDataFresh(data: PageData): boolean {
    return Date.now() - data.lastModified < this.CACHE_TTL;
  }
  
  /**
   * Cleanup old cache entries
   */
  private cleanupCache(): void {
    const now = Date.now();
    
    // Remove stale entries
    for (const [key, value] of this.memoryCache.entries()) {
      if (now - value.lastModified > this.CACHE_TTL) {
        this.memoryCache.delete(key);
      }
    }
    
    // Limit cache size
    if (this.memoryCache.size > this.MAX_CACHE_SIZE) {
      const sorted = Array.from(this.memoryCache.entries())
        .sort((a, b) => a[1].lastModified - b[1].lastModified);
      
      const toRemove = sorted.slice(0, sorted.length - this.MAX_CACHE_SIZE);
      toRemove.forEach(([key]) => this.memoryCache.delete(key));
    }
  }
  
  /**
   * Schedule save to disk
   */
  private scheduleSave(): void {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
    }
    
    this.writeTimer = setTimeout(() => {
      this.saveToDisk();
    }, this.WRITE_DELAY);
  }
  
  /**
   * Save state to disk
   */
  public async saveToDisk(): Promise<void> {
    const statePath = path.join(this.dataDir, this.stateFile);
    
    // Convert Map to object for serialization
    const pagesObj: Record<string, Omit<PageData, 'image'>> = {};
    this.memoryCache.forEach((value, key) => {
      const { image, ...rest } = value;
      pagesObj[key] = rest;
    });
    
    const state: any = {
      version: 2,
      currentPageId: this.currentPageId,
      pages: pagesObj,
      globalSnapshot: this.globalSnapshot,
      timestamp: Date.now()
    };
    
    try {
      await fs.promises.writeFile(statePath, JSON.stringify(state, null, 2), 'utf-8');
    } catch (error) {
      console.error('Failed to save state:', error);
    }
  }
  
  /**
   * Load state from disk
   */
  private async loadFromDisk(): Promise<void> {
    const statePath = path.join(this.dataDir, this.stateFile);
    
    try {
      if (!fs.existsSync(statePath)) {
        console.log('[StateManager] No state file found at:', statePath);
        // Initialize with default state
        this.currentPageId = 'page:page';
        this.memoryCache.clear();
        return;
      }
      
      const content = await fs.promises.readFile(statePath, 'utf-8');
      const state = JSON.parse(content);
      
      // Check version but allow older states for MCP sync
      if (state.version !== 2) {
        console.log('[StateManager] State version mismatch:', state.version);
        return;
      }
      
      this.currentPageId = state.currentPageId || 'page:page';
      this.globalSnapshot = state.globalSnapshot;
      
      // Load pages
      if (state.pages) {
        Object.entries(state.pages).forEach(([pageId, pageData]: [string, any]) => {
          this.memoryCache.set(pageId, {
            ...pageData,
            pageId,
            lastModified: pageData.lastModified || state.timestamp
          });
        });
      }
      
      // Load images
      for (const pageId of this.memoryCache.keys()) {
        const imageData = await this.loadImage(pageId);
        if (imageData) {
          const page = this.memoryCache.get(pageId)!;
          page.image = {
            png: imageData,
            timestamp: Date.now()
          };
        }
      }
    } catch (error) {
      console.error('Failed to load state:', error);
    }
  }
  
  /**
   * Create empty page data
   */
  private createEmptyPage(pageId: string): PageData {
    return {
      pageId,
      shapes: [],
      shapeCount: 0,
      textContent: [],
      extractedText: 'Empty page',
      lastModified: Date.now()
    };
  }
  
  /**
   * Clear all data
   */
  public clear(): void {
    this.memoryCache.clear();
    this.globalSnapshot = null;
    this.currentPageId = 'page:page';
  }
}