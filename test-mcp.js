#!/usr/bin/env node

/**
 * Test MCP server functionality
 */

const { spawn } = require('child_process');
const path = require('path');

console.log('🧪 Testing AIDraw MCP Server...\n');

const serverPath = path.join(__dirname, 'dist', 'mcp-server.js');

// Start MCP server
const mcp = spawn('node', [serverPath], {
  stdio: ['pipe', 'pipe', 'pipe']
});

let output = '';
let errors = '';

mcp.stdout.on('data', (data) => {
  output += data.toString();
});

mcp.stderr.on('data', (data) => {
  errors += data.toString();
  console.log('Server log:', data.toString());
});

// Send test requests
async function runTests() {
  console.log('📋 Running MCP tests...\n');
  
  const tests = [
    {
      name: 'Test Connection',
      request: {
        jsonrpc: '2.0',
        method: 'tools/call',
        params: {
          name: 'test_connection',
          arguments: {}
        },
        id: 1
      }
    },
    {
      name: 'List Pages',
      request: {
        jsonrpc: '2.0',
        method: 'tools/call',
        params: {
          name: 'list_pages',
          arguments: {}
        },
        id: 2
      }
    },
    {
      name: 'Get Canvas Text',
      request: {
        jsonrpc: '2.0',
        method: 'tools/call',
        params: {
          name: 'get_canvas_text',
          arguments: {}
        },
        id: 3
      }
    }
  ];
  
  for (const test of tests) {
    console.log(`\n🔍 ${test.name}:`);
    console.log('Request:', JSON.stringify(test.request.params));
    
    mcp.stdin.write(JSON.stringify(test.request) + '\n');
    
    // Wait for response
    await new Promise(resolve => setTimeout(resolve, 500));
    
    // Parse output for this test
    const lines = output.split('\n');
    const response = lines.find(line => {
      try {
        const json = JSON.parse(line);
        return json.id === test.request.id;
      } catch {
        return false;
      }
    });
    
    if (response) {
      const json = JSON.parse(response);
      if (json.result?.content?.[0]?.text) {
        console.log('Response:', json.result.content[0].text.substring(0, 200));
      } else {
        console.log('Response:', JSON.stringify(json.result || json.error));
      }
    }
  }
  
  console.log('\n✅ Tests complete');
  
  // Kill server
  mcp.kill();
  process.exit(0);
}

// Wait for server to initialize
setTimeout(runTests, 1000);

// Handle timeout
setTimeout(() => {
  console.error('\n❌ Tests timed out');
  mcp.kill();
  process.exit(1);
}, 10000);