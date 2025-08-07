import * as vscode from 'vscode';
import { CanvasPanel } from './CanvasPanel';
import { StateManager } from '../services/StateManager';
import * as path from 'path';

let canvasPanel: CanvasPanel | undefined;

/**
 * Extension activation
 */
export function activate(context: vscode.ExtensionContext) {
  console.log('AIDraw extension activated');
  console.log('Extension path:', context.extensionPath);
  
  // Reset any existing instance and set extension path
  StateManager.resetInstance();
  StateManager.setExtensionPath(context.extensionPath);
  
  // Initialize state manager with correct path
  const stateManager = StateManager.getInstance();
  console.log('State will be saved in:', context.extensionPath + '/.tldraw/');
  
  // Register open canvas command
  const openCanvasCommand = vscode.commands.registerCommand('aidraw.openCanvas', () => {
    try {
      // Check if panel exists and is still valid
      if (canvasPanel) {
        try {
          canvasPanel.reveal();
          return;
        } catch (e) {
          // Panel was disposed, create new one
          console.log('Previous panel was disposed, creating new one');
          canvasPanel = undefined;
        }
      }
      
      // Create new panel with disposal callback
      canvasPanel = new CanvasPanel(context, stateManager, () => {
        console.log('Canvas panel was disposed');
        canvasPanel = undefined;
      });
      
    } catch (error) {
      console.error('Error opening canvas:', error);
      vscode.window.showErrorMessage(`Failed to open canvas: ${error}`);
    }
  });
  
  // Register MCP info command
  const showMCPInfoCommand = vscode.commands.registerCommand('aidraw.showMCPInfo', () => {
    const extensionPath = context.extensionPath;
    const serverPath = path.join(extensionPath, 'dist', 'mcp-server.js');
    
    const outputChannel = vscode.window.createOutputChannel('AIDraw MCP Info');
    outputChannel.clear();
    outputChannel.appendLine('=== AIDraw MCP Server Configuration ===\n');
    outputChannel.appendLine('Add this to your Claude Desktop config file:');
    outputChannel.appendLine('(~/Library/Application Support/Claude/claude_desktop_config.json)\n');
    outputChannel.appendLine(JSON.stringify({
      "mcpServers": {
        "aidraw": {
          "command": "node",
          "args": [serverPath]
        }
      }
    }, null, 2));
    outputChannel.appendLine('\n=== Available Tools ===\n');
    outputChannel.appendLine('• get_canvas - Get canvas state with image');
    outputChannel.appendLine('• list_pages - List all canvas pages');
    outputChannel.appendLine('• get_canvas_text - Extract text from canvas');
    outputChannel.appendLine('• test_connection - Test MCP connection');
    outputChannel.appendLine('\n=== How to Use ===\n');
    outputChannel.appendLine('1. Copy the configuration above');
    outputChannel.appendLine('2. Add it to your Claude Desktop config');
    outputChannel.appendLine('3. Restart Claude Desktop');
    outputChannel.appendLine('4. Open AIDraw canvas and draw something');
    outputChannel.appendLine('5. In Claude, use: "Use the get_canvas tool"');
    outputChannel.show();
    
    vscode.window.showInformationMessage('MCP configuration shown in output panel');
  });
  
  // Create status bar item
  const statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100
  );
  statusBarItem.text = '$(paintbrush) AIDraw';
  statusBarItem.tooltip = 'Open AIDraw Canvas';
  statusBarItem.command = 'aidraw.openCanvas';
  statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
  statusBarItem.show();
  
  // Register disposables
  context.subscriptions.push(
    openCanvasCommand,
    showMCPInfoCommand,
    statusBarItem
  );
}

/**
 * Extension deactivation
 */
export function deactivate() {
  console.log('AIDraw extension deactivated');
  if (canvasPanel) {
    canvasPanel.dispose();
  }
}