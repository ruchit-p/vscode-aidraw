import { TLSnapshot } from 'tldraw';

// Canvas Data Types
export interface CanvasImage {
  png?: string;
  svg?: string;
  timestamp: number;
}

export interface PageData {
  pageId: string;
  snapshot?: TLSnapshot;
  image?: CanvasImage;
  shapes: any[];
  shapeCount: number;
  textContent: string[];
  extractedText: string;
  lastModified: number;
}

export interface CanvasState {
  version: number;
  currentPageId: string;
  pages: Map<string, PageData>;
  globalSnapshot?: TLSnapshot;
  timestamp: number;
}

// Message Types for WebView Communication
export type MessageType = 
  | 'ready'
  | 'canvas-update'
  | 'page-image-update'
  | 'capture-request'
  | 'capture-response'
  | 'load-snapshot'
  | 'get-snapshot'
  | 'snapshot-response'
  | 'export-request'
  | 'manual-save';

export interface WebViewMessage {
  type: MessageType;
  payload?: any;
}

export interface CanvasUpdatePayload {
  snapshot: TLSnapshot;
  pageId: string;
  currentPageId: string;
  timestamp: number;
  image?: CanvasImage;
}

export interface PageImageUpdatePayload {
  pageId: string;
  image: CanvasImage;
  timestamp: number;
}

export interface ExportRequestPayload {
  format: 'svg' | 'png';
  content: string;
}

// MCP Server Types
export interface MCPTool {
  name: string;
  description: string;
  inputSchema: any;
}

export interface MCPToolResponse {
  content: Array<{
    type: 'text' | 'image';
    text?: string;
    data?: string;
    mimeType?: string;
  }>;
}

// Configuration Types
export interface AIDrawConfig {
  autoSaveInterval: number;
  imageCaptureDelay: number;
  imageQuality: number;
  cacheMaxSize: number;
  cacheMaxAge: number;
}

// Service Configuration
export interface ServiceConfig {
  debounceDelay: number;
  imageCaptureDelay: number;
  minCaptureInterval: number;
  cacheMaxAge: number;
  cacheMaxSize: number;
  imageQuality: number;
}