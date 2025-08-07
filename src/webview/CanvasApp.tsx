import React, { useEffect, useCallback, useRef, useMemo } from 'react';
import { Tldraw, Editor, TLUiOverrides, exportToBlob } from 'tldraw';
import 'tldraw/tldraw.css';
import { WebViewMessage, CanvasImage } from '../types';

declare global {
  interface Window {
    vscode?: {
      postMessage: (message: WebViewMessage) => void;
      getState: () => any;
      setState: (state: any) => void;
    };
  }
}

// Get VSCode API with fallback
const getVSCodeAPI = () => {
  if (typeof window !== 'undefined' && window.vscode) {
    return window.vscode;
  }
  // Fallback for development/testing
  return {
    postMessage: (message: any) => {
      console.log('[Dev Mode] Message to extension:', message);
    },
    getState: () => null,
    setState: (state: any) => {
      console.log('[Dev Mode] State saved:', state);
    }
  };
};

// Configuration constants
const CONFIG = {
  DEBOUNCE_DELAY: 500,
  IMAGE_CAPTURE_DELAY: 2000,
  MIN_CAPTURE_INTERVAL: 5000,
  CACHE_MAX_AGE: 60000,
  CACHE_MAX_SIZE: 10,
  // Adjust image scale dynamically; default 1 (will be overridden per-page if needed)
  IMAGE_SCALE: 0.5,
  // Maximum dimension (width or height) for exported image to fit nicely in chat previews
  IMAGE_MAX_DIM: 800,
  // Increase padding so exported snapshots don't clip thick strokes or handwriting near the edges
  // MARK: Export tuning – tweak padding for full-frame capture
  IMAGE_PADDING: 120
};

export const CanvasApp: React.FC = () => {
  const editorRef = useRef<Editor | null>(null);
  const lastPageIdRef = useRef<string | null>(null);
  const imageCache = useRef<Map<string, { data: string; timestamp: number }>>(new Map());
  
  // Debounce timers
  const changeTimer = useRef<number | null>(null);
  const imageTimer = useRef<number | null>(null);
  const lastCaptureTime = useRef<number>(0);
  
  // Capture state
  const isCapturing = useRef<boolean>(false);
  const pendingCapture = useRef<string | null>(null);
  
  /**
   * Send message to extension
   */
  const sendMessage = useCallback((message: WebViewMessage) => {
    const vscode = getVSCodeAPI();
    if (vscode) {
      vscode.postMessage(message);
    }
  }, []);
  
  /**
   * Cleanup image cache
   */
  const cleanupCache = useCallback(() => {
    const now = Date.now();
    const entries = Array.from(imageCache.current.entries());
    
    // Remove old entries
    entries.forEach(([key, value]) => {
      if (now - value.timestamp > CONFIG.CACHE_MAX_AGE) {
        imageCache.current.delete(key);
      }
    });
    
    // Limit size
    if (imageCache.current.size > CONFIG.CACHE_MAX_SIZE) {
      const sorted = entries.sort((a, b) => a[1].timestamp - b[1].timestamp);
      sorted.slice(0, sorted.length - CONFIG.CACHE_MAX_SIZE)
        .forEach(([key]) => imageCache.current.delete(key));
    }
  }, []);
  
  /**
   * Capture page image with optimizations
   */
  const captureImage = useCallback(async (
    editor: Editor,
    pageId: string,
    force: boolean = false
  ): Promise<CanvasImage | null> => {
    // Check if already capturing
    if (isCapturing.current && !force) {
      return null;
    }
    
    // Check cache
    const cached = imageCache.current.get(pageId);
    if (cached && !force && Date.now() - cached.timestamp < CONFIG.CACHE_MAX_AGE) {
      return { png: cached.data, timestamp: cached.timestamp };
    }
    
    // Rate limiting
    const now = Date.now();
    if (!force && now - lastCaptureTime.current < CONFIG.MIN_CAPTURE_INTERVAL) {
      return null;
    }
    
    // Only capture current page (avoid expensive page switching)
    if (editor.getCurrentPageId() !== pageId && !force) {
      return null;
    }
    
    const shapes = editor.getCurrentPageShapes();
    if (shapes.length === 0 && !force) {
      return null;
    }
    
    isCapturing.current = true;
    lastCaptureTime.current = now;
    
    try {
      // Get all shapes on the current page
      const shapeIds = Array.from(editor.getCurrentPageShapeIds());
      
      // If no shapes, return null
      if (shapeIds.length === 0) {
        console.log('No shapes to capture on page:', pageId);
        return null;
      }
      
      // Calculate bounds to include all shapes
      let bounds = editor.getCurrentPageBounds();
      
      // If we can't get current page bounds, try getting bounds from all shapes
      if (!bounds && shapeIds.length > 0) {
        // Select all shapes temporarily to get their bounds
        editor.selectAll();
        const selectionBounds = editor.getSelectionPageBounds();
        bounds = selectionBounds || undefined; // Convert null to undefined
        editor.selectNone(); // Clear selection
      }
      
      // Export to PNG with proper bounds calculation
      const blob = await exportToBlob({
        editor,
        ids: shapeIds,
        format: 'png',
        opts: {
          background: true,
          padding: CONFIG.IMAGE_PADDING,
          scale: CONFIG.IMAGE_SCALE,
          ...(bounds && { bounds }) // Only include bounds if we have them
        }
      });
      
      // Convert to base64
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.readAsDataURL(blob);
      });
      
      // Update cache
      cleanupCache();
      imageCache.current.set(pageId, { data: base64, timestamp: now });
      
      return { png: base64, timestamp: now };
    } catch (error) {
      console.error('Failed to capture image:', error);
      return null;
    } finally {
      isCapturing.current = false;
    }
  }, [cleanupCache]);
  
  /**
   * Schedule image capture with debouncing
   */
  const scheduleImageCapture = useCallback((editor: Editor, pageId: string) => {
    if (imageTimer.current) {
      window.clearTimeout(imageTimer.current);
    }
    
    pendingCapture.current = pageId;
    
    imageTimer.current = window.setTimeout(async () => {
      if (pendingCapture.current === pageId) {
        const image = await captureImage(editor, pageId);
        if (image) {
          sendMessage({
            type: 'page-image-update',
            payload: { pageId, image, timestamp: Date.now() }
          });
        }
        pendingCapture.current = null;
      }
    }, CONFIG.IMAGE_CAPTURE_DELAY);
  }, [captureImage, sendMessage]);
  
  /**
   * Save snapshot with debouncing
   */
  const saveSnapshot = useCallback((editor: Editor) => {
    const snapshot = editor.store.getSnapshot();
    const vscode = getVSCodeAPI();
    vscode.setState({ snapshot });
    
    sendMessage({
      type: 'canvas-update',
      payload: {
        snapshot,
        pageId: editor.getCurrentPageId(),
        currentPageId: editor.getCurrentPageId(),
        timestamp: Date.now()
      }
    });
  }, [sendMessage]);
  
  /**
   * Handle editor mount
   */
  const handleMount = useCallback((editor: Editor) => {
    editorRef.current = editor;
    
    // Notify extension we're ready
    sendMessage({ type: 'ready' });
    
    // Load saved state
    const vscode = getVSCodeAPI();
    const savedState = vscode.getState();
    if (savedState?.snapshot) {
      editor.store.loadSnapshot(savedState.snapshot);
    }
    
    // Capture current page after mount
    setTimeout(() => {
      scheduleImageCapture(editor, editor.getCurrentPageId());
    }, 1000);
    
    // Handle changes
    const handleChange = () => {
      const currentPageId = editor.getCurrentPageId();
      const pageChanged = lastPageIdRef.current !== null && 
                         lastPageIdRef.current !== currentPageId;
      
      // Handle page switch
      if (pageChanged) {
        // Use cached image for old page if available
        if (lastPageIdRef.current) {
          const cached = imageCache.current.get(lastPageIdRef.current);
          if (cached) {
            sendMessage({
              type: 'page-image-update',
              payload: {
                pageId: lastPageIdRef.current,
                image: { png: cached.data, timestamp: cached.timestamp },
                timestamp: Date.now()
              }
            });
          }
        }
        
        lastPageIdRef.current = currentPageId;
        scheduleImageCapture(editor, currentPageId);
      }
      
      // Debounce snapshot save
      if (changeTimer.current) {
        window.clearTimeout(changeTimer.current);
      }
      
      changeTimer.current = window.setTimeout(() => {
        saveSnapshot(editor);
        
        // Schedule image capture if on same page
        if (!pageChanged && editor.getCurrentPageId() === currentPageId) {
          scheduleImageCapture(editor, currentPageId);
        }
      }, CONFIG.DEBOUNCE_DELAY);
    };
    
    // Listen to document changes only (not UI state)
    const unsubscribe = editor.store.listen(handleChange, {
      source: 'user',
      scope: 'document'
    });
    
    // Cleanup
    return () => {
      unsubscribe();
      if (changeTimer.current) window.clearTimeout(changeTimer.current);
      if (imageTimer.current) window.clearTimeout(imageTimer.current);
    };
  }, [saveSnapshot, scheduleImageCapture, sendMessage]);
  
  /**
   * Handle messages from extension
   */
  useEffect(() => {
    const handleMessage = async (event: MessageEvent<WebViewMessage>) => {
      const { type, payload } = event.data;
      
      if (!editorRef.current) return;
      
      switch (type) {
        case 'load-snapshot':
          if (payload) {
            editorRef.current.store.loadSnapshot(payload);
          }
          break;
          
        case 'get-snapshot':
          sendMessage({
            type: 'snapshot-response',
            payload: editorRef.current.store.getSnapshot()
          });
          break;
          
        case 'capture-request':
          const pageId = payload?.pageId || editorRef.current.getCurrentPageId();
          const image = await captureImage(editorRef.current, pageId, true);
          if (image) {
            sendMessage({
              type: 'capture-response',
              payload: { pageId, image, timestamp: Date.now() }
            });
          }
          break;
      }
    };
    
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [captureImage, sendMessage]);
  
  /**
   * Manual save handler for current page
   */
  const handleManualSave = useCallback(async () => {
    if (!editorRef.current) return;
    
    const editor = editorRef.current;
    const pageId = editor.getCurrentPageId();
    
    // Show feedback
    console.log('Manual save triggered for page:', pageId);
    
    // Force capture with immediate save
    const image = await captureImage(editor, pageId, true);
    if (image) {
      // Send to extension for immediate save
      sendMessage({
        type: 'manual-save',
        payload: { 
          pageId, 
          image, 
          timestamp: Date.now(),
          forceSave: true
        }
      });
      
      // Update cache
      imageCache.current.set(pageId, { 
        data: image.png || '', 
        timestamp: Date.now() 
      });
      
      // Also trigger canvas update to ensure state is saved
      saveSnapshot(editor);
      
      // Show success feedback (you could add a toast notification here)
      console.log('✅ Page saved successfully!');
    }
  }, [captureImage, saveSnapshot, sendMessage]);
  
  /**
   * Custom UI overrides
   */
  const overrides: TLUiOverrides = useMemo(() => ({
    actions(editor, actions) {
      return {
        ...actions,
        'save-page': {
          id: 'save-page',
          label: '💾 Save Page for AI',
          kbd: '$s',
          onSelect: handleManualSave
        },
        'export-svg': {
          id: 'export-svg',
          label: 'Export as SVG',
          kbd: '$e',
          onSelect: async () => {
            const svg = await editor.getSvgString(
              Array.from(editor.getCurrentPageShapeIds())
            );
            sendMessage({
              type: 'export-request',
              payload: { format: 'svg', content: svg?.svg || '' }
            });
          }
        },
        'export-png': {
          id: 'export-png',
          label: 'Export as PNG',
          onSelect: async () => {
            const blob = await exportToBlob({
              editor,
              ids: Array.from(editor.getCurrentPageShapeIds()),
              format: 'png',
              opts: {
                background: true,
                padding: 32,
                scale: 2 // High quality for manual export
              }
            });
            
            const reader = new FileReader();
            reader.onloadend = () => {
              sendMessage({
                type: 'export-request',
                payload: { format: 'png', content: reader.result as string }
              });
            };
            reader.readAsDataURL(blob);
          }
        }
      };
    },
    tools(editor, tools) {
      // Add save button to the toolbar
      return tools;
    }
  }), [sendMessage, handleManualSave]);
  
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      {/* Manual Save Button - Always visible */}
      <button
        onClick={handleManualSave}
        style={{
          position: 'absolute',
          bottom: '20px',
          right: '20px',
          zIndex: 1000,
          padding: '8px 16px',
          backgroundColor: '#007ACC',
          color: 'white',
          border: 'none',
          borderRadius: '6px',
          cursor: 'pointer',
          fontSize: '14px',
          fontWeight: 'bold',
          boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px'
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = '#005a9e';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = '#007ACC';
        }}
        title="Save current page for AI assistant (Cmd+S)"
      >
        💾 Save for AI
      </button>
      <Tldraw
        onMount={handleMount}
        overrides={overrides}
        inferDarkMode
        assetUrls={{
          fonts: {
            draw: 'https://unpkg.com/@tldraw/assets@2.0.0/fonts/Shantell_Sans-Tldrawish.woff2',
            serif: 'https://unpkg.com/@tldraw/assets@2.0.0/fonts/IBMPlexSerif-Medium.woff2',
            sansSerif: 'https://unpkg.com/@tldraw/assets@2.0.0/fonts/IBMPlexSans-Medium.woff2',
            monospace: 'https://unpkg.com/@tldraw/assets@2.0.0/fonts/IBMPlexMono-Medium.woff2'
          }
        }}
      />
    </div>
  );
};