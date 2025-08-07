import * as vscode from 'vscode';
import * as path from 'path';
import { StateManager } from '../services/StateManager';
import { WebViewMessage } from '../types';

/**
 * Manages the canvas webview panel
 */
export class CanvasPanel {
  private panel: vscode.WebviewPanel | undefined;
  private readonly context: vscode.ExtensionContext;
  private readonly stateManager: StateManager;
  private autoSaveTimer: NodeJS.Timeout | undefined;
  private disposables: vscode.Disposable[] = [];
  private onDisposeCallback?: () => void;
  
  constructor(context: vscode.ExtensionContext, stateManager: StateManager, onDispose?: () => void) {
    this.context = context;
    this.stateManager = stateManager;
    this.onDisposeCallback = onDispose;
    
    // Create webview panel
    this.panel = vscode.window.createWebviewPanel(
      'aidrawCanvas',
      'AIDraw Canvas',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.file(path.join(context.extensionPath, 'dist')),
          vscode.Uri.file(path.join(context.extensionPath, 'media'))
        ]
      }
    );
    
    // Set icon
    this.panel.iconPath = {
      light: vscode.Uri.file(path.join(context.extensionPath, 'media', 'icon-light.svg')),
      dark: vscode.Uri.file(path.join(context.extensionPath, 'media', 'icon-dark.svg'))
    };
    
    // Set content
    this.panel.webview.html = this.getWebviewContent();
    
    // Handle messages
    this.panel.webview.onDidReceiveMessage(
      (message: WebViewMessage) => this.handleMessage(message),
      null,
      this.disposables
    );
    
    // Handle disposal
    this.panel.onDidDispose(
      () => this.dispose(),
      null,
      this.disposables
    );
    
    // Load saved state
    this.loadSavedState();
  }
  
  /**
   * Handle messages from webview
   */
  private async handleMessage(message: WebViewMessage) {
    switch (message.type) {
      case 'ready':
        console.log('Canvas webview ready');
        await this.loadSavedState();
        break;
        
      case 'canvas-update':
        // Save snapshot to state manager
        if (message.payload?.snapshot) {
          await this.stateManager.updateSnapshot(
            message.payload.snapshot,
            message.payload.currentPageId
          );
          this.scheduleAutoSave();
          
          // Force immediate save for MCP sync
          console.log('[CanvasPanel] Forcing immediate state save for MCP sync');
          await this.forceSaveState();
        }
        break;
        
      case 'page-image-update':
        // Update page image in state manager
        if (message.payload?.pageId && message.payload?.image) {
          await this.stateManager.updatePage(message.payload.pageId, {
            image: message.payload.image
          });
        }
        break;
        
      case 'capture-response':
        // Handle capture response
        if (message.payload?.pageId && message.payload?.image) {
          await this.stateManager.updatePage(message.payload.pageId, {
            image: message.payload.image
          });
        }
        break;
        
      case 'export-request':
        // Handle export
        await this.handleExport(message.payload);
        break;
        
      case 'snapshot-response':
        // Handle snapshot response
        if (message.payload) {
          await this.stateManager.updateSnapshot(message.payload);
        }
        break;
        
      case 'manual-save':
        // Handle manual save from button
        console.log('[CanvasPanel] Manual save requested for page:', message.payload?.pageId);
        if (message.payload?.pageId && message.payload?.image) {
          // Update page with new image
          await this.stateManager.updatePage(message.payload.pageId, {
            image: message.payload.image
          });
          
          // Force immediate disk save for MCP
          await this.forceSaveState();
          
          // Show success notification
          vscode.window.showInformationMessage(
            `✅ Page saved for AI assistant! The canvas snapshot is now available.`
          );
          
          console.log('[CanvasPanel] Manual save completed successfully');
        }
        break;
        
      default:
        console.log('Unknown message type:', message.type);
    }
  }
  
  /**
   * Handle export request
   */
  private async handleExport(payload: any) {
    if (!payload) return;
    
    const { format, content } = payload;
    
    if (format === 'svg' || format === 'png') {
      // Copy to clipboard
      await vscode.env.clipboard.writeText(content);
      vscode.window.showInformationMessage(`Canvas exported to clipboard as ${format.toUpperCase()}`);
    }
  }
  
  /**
   * Schedule auto-save
   */
  private scheduleAutoSave() {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
    }
    
    // Get config
    const config = vscode.workspace.getConfiguration('aidraw');
    const interval = config.get<number>('autoSaveInterval', 5000);
    
    this.autoSaveTimer = setTimeout(async () => {
      // State is already saved in StateManager
      console.log('Auto-save triggered');
    }, interval);
  }
  
  /**
   * Load saved state
   */
  private async loadSavedState() {
    if (!this.panel) return;
    
    const snapshot = this.stateManager.getSnapshot();
    if (snapshot) {
      this.panel.webview.postMessage({
        type: 'load-snapshot',
        payload: snapshot
      });
    }
  }
  
  /**
   * Force save state immediately
   */
  private async forceSaveState() {
    // Access private method through reflection for immediate save
    const stateManager = this.stateManager as any;
    if (stateManager.saveToDisk) {
      await stateManager.saveToDisk();
    }
  }
  
  /**
   * Get webview HTML content
   */
  private getWebviewContent(): string {
    if (!this.panel) {
      throw new Error('Panel not initialized');
    }
    const webview = this.panel.webview;
    const extensionUri = this.context.extensionUri;
    
    // Get resource URIs
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'canvas.js')
    );
    
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extensionUri, 'media', 'style.css')
    );
    
    // Get CSP
    const nonce = this.getNonce();
    const csp = [
      `default-src 'none'`,
      `style-src ${webview.cspSource} 'unsafe-inline' https://unpkg.com`,
      `font-src ${webview.cspSource} https://unpkg.com data:`,
      `img-src ${webview.cspSource} data: blob: https:`,
      `script-src 'nonce-${nonce}'`,
      `connect-src ${webview.cspSource} https://unpkg.com`
    ].join('; ');
    
    return `<!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="${csp}">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <link href="${styleUri}" rel="stylesheet">
      <title>AIDraw Canvas</title>
      <style>
        body {
          margin: 0;
          padding: 0;
          overflow: hidden;
          width: 100vw;
          height: 100vh;
        }
        #root {
          width: 100%;
          height: 100%;
        }
      </style>
    </head>
    <body>
      <div id="root"></div>
      <script nonce="${nonce}" src="${scriptUri}"></script>
    </body>
    </html>`;
  }
  
  /**
   * Generate nonce for CSP
   */
  private getNonce(): string {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
      text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
  }
  
  /**
   * Reveal the panel
   */
  public reveal() {
    if (!this.panel) {
      throw new Error('Panel has been disposed');
    }
    this.panel.reveal();
  }
  
  /**
   * Dispose resources
   */
  public dispose() {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
    }
    
    // Clean up disposables
    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }
    
    // Dispose panel
    if (this.panel) {
      this.panel.dispose();
      this.panel = undefined;
    }
    
    // Call disposal callback
    if (this.onDisposeCallback) {
      this.onDisposeCallback();
    }
  }
}