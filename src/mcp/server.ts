import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from '@modelcontextprotocol/sdk/types.js';
import { StateManager } from '../services/StateManager';
import { MCPToolResponse } from '../types';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * MCP Server for AIDraw Canvas
 * Provides tools for AI assistants to interact with the canvas
 */
export class AIDrawMCPServer {
  private server: Server;
  private stateManager: StateManager;
  private stateWatcher: fs.FSWatcher | null = null;
  
  constructor() {
    try {
      // Set extension path if available from environment or command line
      const extensionPath = process.env.AIDRAW_EXTENSION_PATH || path.dirname(path.dirname(__dirname));
      if (extensionPath && fs.existsSync(extensionPath)) {
        StateManager.setExtensionPath(extensionPath);
        console.error(`[MCP Server] Using extension path: ${extensionPath}`);
      }
      
      this.stateManager = StateManager.getInstance();
      this.setupFileWatcher();
      
      // Initialize MCP server
      this.server = new Server({
        name: 'aidraw-canvas',
        version: '1.0.0'
      }, {
        capabilities: {
          tools: {}
        }
      });
      
      this.setupHandlers();
    } catch (error) {
      console.error('[MCP Server] Error during initialization:', error);
      throw error;
    }
  }
  
  /**
   * Setup request handlers
   */
  private setupHandlers(): void {
    // List available tools
    (this.server as any).setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'get_canvas',
          description: 'Get the current canvas state with image snapshot',
          inputSchema: {
            type: 'object',
            properties: {
              page_id: {
                type: 'string',
                description: 'Page ID to retrieve (e.g., "page:page"). Defaults to current page.',
                default: null
              }
            }
          }
        },
        {
          name: 'list_pages',
          description: 'List all pages in the canvas',
          inputSchema: {
            type: 'object',
            properties: {}
          }
        },
        {
          name: 'get_canvas_text',
          description: 'Get all text content from the canvas',
          inputSchema: {
            type: 'object',
            properties: {
              page_id: {
                type: 'string',
                description: 'Page ID to get text from. Defaults to all pages.',
                default: null
              }
            }
          }
        },
        {
          name: 'test_connection',
          description: 'Test the MCP server connection',
          inputSchema: {
            type: 'object',
            properties: {}
          }
        }
      ]
    }));
    
    // Handle tool calls
    (this.server as any).setRequestHandler(CallToolRequestSchema, async (request: any) => {
      const { name, arguments: args } = request.params;
      
      try {
        switch (name) {
          case 'get_canvas':
            return await this.getCanvas(args);
            
          case 'list_pages':
            return await this.listPages();
            
          case 'get_canvas_text':
            return await this.getCanvasText(args);
            
          case 'test_connection':
            return this.testConnection();
            
          default:
            throw new Error(`Unknown tool: ${name}`);
        }
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: `Error: ${error instanceof Error ? error.message : String(error)}`
          }]
        };
      }
    });
  }
  
  /**
   * Get canvas state for a specific page
   */
  private async getCanvas(args: any): Promise<any> {
    try {
      const pageId = args?.page_id || this.stateManager.getCurrentPageId();
      
      console.error(`[MCP Server] getCanvas called with pageId: ${pageId}`);
      
      const pageData = await this.stateManager.getPage(pageId);
    
    if (!pageData) {
      const allPages = this.stateManager.getAllPages();
      console.error(`[MCP Server] Page "${pageId}" not found. Available pages: ${allPages.map(p => p.pageId).join(', ')}`);
      
      return {
        content: [{
          type: 'text',
          text: `Page "${pageId}" not found. Available pages: ${allPages.length > 0 ? allPages.map(p => p.pageId).join(', ') : 'none'}. Please ensure the canvas is open in VSCode.`
        }]
      };
    }
    
    const contents: any[] = [];
    
    // Add image if available
    if (pageData.image?.png) {
      let base64Data = pageData.image.png;
      // Remove data URI prefix for MCP
      if (base64Data.startsWith('data:')) {
        const commaIndex = base64Data.indexOf(',');
        if (commaIndex !== -1) {
          base64Data = base64Data.substring(commaIndex + 1);
        }
      }
      
      contents.push({
        type: 'image',
        data: base64Data,
        mimeType: 'image/png'
      });
    }
    
    // Add text description
    let description = '# Canvas Analysis\n\n';
    description += `**Page ID:** ${pageId}\n`;
    description += `**Shapes:** ${pageData.shapeCount || 0}\n`;
    
    if (pageData.shapeCount > 0) {
      description += `**Content Type:** ${
        pageData.textContent.length > 0 ? 'Text and drawings' : 'Drawings only'
      }\n`;
      
      if (pageData.extractedText && pageData.extractedText !== 'Empty page') {
        description += `\n## Text Content\n${pageData.extractedText}\n`;
      }
    } else {
      description += '\n*The canvas is empty*\n';
    }
    
    description += `\n**Last Updated:** ${new Date(pageData.lastModified).toLocaleString()}\n`;
    
    if (!pageData.image?.png) {
      description += '\n*Note: Visual snapshot not available. Draw something on the canvas first.*\n';
    }
    
    contents.push({
      type: 'text',
      text: description
    });
    
    return { content: contents };
    } catch (error) {
      console.error('[MCP Server] Error in getCanvas:', error);
      return {
        content: [{
          type: 'text',
          text: `Error retrieving canvas: ${error instanceof Error ? error.message : String(error)}. Please ensure the canvas is open and has been saved at least once.`
        }]
      };
    }
  }
  
  /**
   * List all available pages
   */
  private async listPages(): Promise<any> {
    console.error('[MCP Server] listPages called');
    
    const pages = this.stateManager.getAllPages();
    const currentPageId = this.stateManager.getCurrentPageId();
    
    console.error(`[MCP Server] Found ${pages.length} pages, current: ${currentPageId}`);
    
    if (pages.length === 0) {
      const stateDir = path.join(os.tmpdir(), 'aidraw-data');
      const stateFile = path.join(stateDir, 'canvas-state.json');
      const exists = fs.existsSync(stateFile);
      
      console.error(`[MCP Server] State file exists: ${exists} at ${stateFile}`);
      
      return {
        content: [{
          type: 'text',
          text: `No pages found. State file ${exists ? 'exists' : 'missing'} at ${stateFile}. Please open the AIDraw canvas in VSCode.`
        }]
      };
    }
    
    let description = `# Canvas Pages (${pages.length} total)\n\n`;
    
    pages.forEach((page, index) => {
      description += `## ${index + 1}. ${page.pageId}`;
      if (page.pageId === currentPageId) {
        description += ' *(current)*';
      }
      description += '\n';
      description += `- Shapes: ${page.shapeCount}\n`;
      if (page.textContent.length > 0) {
        description += `- Text elements: ${page.textContent.length}\n`;
      }
      description += '\n';
    });
    
    return {
      content: [{
        type: 'text',
        text: description
      }]
    };
  }
  
  /**
   * Get text content from canvas
   */
  private async getCanvasText(args: any): Promise<any> {
    const pageId = args?.page_id;
    
    if (pageId) {
      // Get text from specific page
      const pageData = await this.stateManager.getPage(pageId);
      if (!pageData) {
        return {
          content: [{
            type: 'text',
            text: `Page "${pageId}" not found.`
          }]
        };
      }
      
      if (pageData.textContent.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `No text content on page "${pageId}".`
          }]
        };
      }
      
      return {
        content: [{
          type: 'text',
          text: `# Text from ${pageId}\n\n${pageData.textContent.join('\n')}`
        }]
      };
    } else {
      // Get text from all pages
      const pages = this.stateManager.getAllPages();
      const allText: string[] = [];
      
      pages.forEach(page => {
        if (page.textContent.length > 0) {
          allText.push(`## ${page.pageId}`);
          allText.push(...page.textContent);
          allText.push('');
        }
      });
      
      if (allText.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'No text content found on any page.'
          }]
        };
      }
      
      return {
        content: [{
          type: 'text',
          text: `# All Canvas Text\n\n${allText.join('\n')}`
        }]
      };
    }
  }
  
  /**
   * Test connection
   */
  private testConnection(): any {
    return {
      content: [{
        type: 'text',
        text: '✅ AIDraw MCP server is connected and working!'
      }]
    };
  }
  
  /**
   * Setup file watcher for state changes
   */
  private setupFileWatcher(): void {
    // Try extension directory first, then temp directory
    const extensionPath = process.env.AIDRAW_EXTENSION_PATH || path.dirname(path.dirname(__dirname));
    let stateDir = path.join(extensionPath, '.tldraw');
    
    // Fallback to temp directory if extension directory doesn't exist
    if (!fs.existsSync(stateDir)) {
      stateDir = path.join(os.tmpdir(), 'aidraw-data');
    }
    
    const stateFile = path.join(stateDir, 'canvas-state.json');
    
    // Watch the state file for changes
    if (fs.existsSync(stateDir)) {
      console.error(`[MCP Server] Watching state directory: ${stateDir}`);
      
      this.stateWatcher = fs.watch(stateDir, (eventType, filename) => {
        if (filename === 'canvas-state.json') {
          console.error(`[MCP Server] State file changed, reloading...`);
          // Force reload of state
          this.stateManager.clear();
          this.stateManager.getAllPages(); // This will trigger a reload
        }
      });
    } else {
      console.error(`[MCP Server] State directory not found: ${stateDir}`);
      // Create directory if it doesn't exist
      fs.mkdirSync(stateDir, { recursive: true });
    }
  }
  
  /**
   * Start the server
   */
  public async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await (this.server as any).connect(transport);
    
    const extensionPath = process.env.AIDRAW_EXTENSION_PATH || path.dirname(path.dirname(__dirname));
    let stateDir = path.join(extensionPath, '.tldraw');
    if (!fs.existsSync(stateDir)) {
      stateDir = path.join(os.tmpdir(), 'aidraw-data');
    }
    
    console.error('[MCP Server] AIDraw MCP server started successfully');
    console.error(`[MCP Server] State directory: ${stateDir}`);
  }
}

// Entry point when run directly
if (require.main === module) {
  const server = new AIDrawMCPServer();
  
  server.start().catch((error) => {
    console.error('Failed to start MCP server:', error);
    process.exit(1);
  });
  
  // Handle graceful shutdown
  process.on('SIGINT', () => {
    process.exit(0);
  });
  
  process.on('SIGTERM', () => {
    process.exit(0);
  });
}