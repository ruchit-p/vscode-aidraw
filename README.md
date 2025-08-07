# AIDraw VSCode Extension

An AI-powered drawing canvas with MCP (Model Context Protocol) server integration, allowing AI agents to interact with and understand canvas content.

## Features

- **tldraw Canvas**: Full-featured drawing and diagramming canvas
- **MCP Server**: Exposes canvas content through standardized MCP protocol
- **AI Integration**: Any MCP-compatible AI agent can read and analyze canvas
- **Real-time Updates**: Canvas changes are automatically available to connected agents
- **Multiple Tools**: Get canvas content, extract text, analyze layout

## MCP Server Capabilities

### Available Tools

1. **get_canvas_content** - Get the current canvas content in various formats (json, text, summary)
2. **extract_canvas_text** - Extract all text content from the canvas
3. **get_canvas_snapshot** - Get a complete snapshot of the canvas state
4. **analyze_canvas_layout** - Analyze the spatial layout and relationships

### Available Resources

- **canvas://metadata** - Canvas metadata (shape count, last modified, etc.)
- **canvas://text** - All text content from the canvas

### Available Prompts

- **analyze_diagram** - Analyze a diagram on the canvas
- **describe_canvas** - Describe what is drawn on the canvas

## Installation & Setup

### Prerequisites

1. Install dependencies:
```bash
npm install
```

2. Build the extension:
```bash
npm run compile
npm run compile-webview
```

### Running the Extension

1. **Open in VSCode:**
   - Open this project in VSCode
   - Press `F5` to launch the Extension Development Host

2. **Use the Extension:**
   - Click the "🎨 AIDraw" button in the status bar
   - Or use Command Palette (`Cmd+Shift+P`) and search for "AIDraw"
   - The MCP server auto-starts when the extension activates

## Connecting AI Agents to the MCP Server

### For Claude Desktop

Add to your Claude Desktop configuration (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "aidraw": {
      "command": "node",
      "args": ["/path/to/aidraw/dist/mcp-server.js"],
      "transport": "stdio"
    }
  }
}
```

### For Python Clients

```python
from mcp import Client
import asyncio

async def connect_to_canvas():
    client = Client()
    await client.connect_stdio(
        command=["node", "/path/to/dist/mcp-server.js"]
    )
    
    # Get canvas content
    result = await client.call_tool(
        "get_canvas_content",
        {"format": "text"}
    )
    print(result)
    
    # Extract text from canvas
    text = await client.call_tool("extract_canvas_text")
    print(text)

asyncio.run(connect_to_canvas())
```

### For TypeScript/JavaScript Clients

```typescript
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({
    name: 'my-ai-agent',
    version: '1.0.0'
});

const transport = new StdioClientTransport({
    command: 'node',
    args: ['/path/to/dist/mcp-server.js']
});

await client.connect(transport);

// Use the canvas tools
const canvasContent = await client.callTool(
    'get_canvas_content',
    { format: 'json' }
);
```

## Development

### Project Structure

```
aidraw/
├── src/
│   ├── extension.ts              # Main extension entry
│   ├── mcp/                      # MCP server implementation
│   │   ├── UnifiedMCPServer.ts  # MCP server class
│   │   └── MCPServerManager.ts  # Server lifecycle management
│   ├── providers/                # VSCode providers
│   │   ├── CanvasProvider.ts    # Canvas webview provider
│   │   └── PanelManager.ts      # Panel coordination
│   └── webviews/                 # React webview
│       └── canvas/               # tldraw canvas app
├── dist/                         # Compiled output
│   ├── extension.js             # Extension bundle
│   ├── mcp-server.js           # MCP server bundle
│   └── canvas.js               # Webview bundle
└── package.json
```

### Commands

- `npm run compile` - Compile extension and MCP server
- `npm run compile-webview` - Compile canvas webview
- `npm run watch` - Watch extension changes
- `npm run watch-webview` - Watch webview changes

### MCP Server Commands

- **Open Canvas**: `AIDraw: Open AIDraw Canvas`
- **Show Connection Info**: `AIDraw: Show MCP Connection Info`
- **Show Storage Location**: `AIDraw: Show Canvas Storage Location`

## How It Works

1. **Canvas Drawing**: Users draw on the tldraw canvas in VSCode
2. **Data Extraction**: Canvas data is extracted including shapes, text, and relationships
3. **MCP Server**: Data is exposed through MCP protocol tools and resources
4. **AI Access**: Any MCP-compatible AI agent can query and analyze the canvas

## Testing the MCP Server

### Manual Testing with MCP Inspector

```bash
# Install MCP Inspector
npm install -g @modelcontextprotocol/inspector

# Run the inspector
mcp-inspector dist/mcp-server.js
```

### Testing with curl (HTTP transport)

If using HTTP transport, you can test with curl:

```bash
# List available tools
curl -X POST http://localhost:3456/tools/list

# Get canvas content
curl -X POST http://localhost:3456/tools/call \
  -H "Content-Type: application/json" \
  -d '{"name": "get_canvas_content", "arguments": {"format": "text"}}'
```

## Configuration

Extension settings in VSCode:

- **aidraw.serverPort**: Port for MCP server (default: 3456)
- **aidraw.transport**: Transport type - "stdio" or "http" (default: "stdio")

## Security

- MCP server runs locally by default (stdio transport)
- No data is sent to external services
- Canvas data stays within your local environment
- HTTP transport should only be used on trusted networks

## Troubleshooting

### MCP Server Not Starting

1. Check the Output panel in VSCode for error messages
2. Ensure all dependencies are installed: `npm install`
3. Rebuild the project: `npm run compile`

### Canvas Not Loading

1. Ensure webviews are compiled: `npm run compile-webview`
2. Check browser console for errors (Help > Toggle Developer Tools)
3. Reload the Extension Development Host window

### AI Agent Can't Connect

1. Verify the MCP server is running (check status bar)
2. Ensure correct path to `mcp-server.js` in client configuration
3. Check that stdio transport is being used (default)

## License

This extension uses tldraw which requires a commercial license for production use without watermark.

## Contributing

Contributions are welcome! Please feel free to submit issues and pull requests.

## Acknowledgments

- Built with [tldraw](https://tldraw.com)
- Uses [Model Context Protocol (MCP)](https://modelcontextprotocol.io) by Anthropic
- Powered by VSCode Extension API