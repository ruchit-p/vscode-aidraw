const path = require('path');

/** @type {import('webpack').Configuration[]} */
module.exports = [
  // Extension bundle
  {
    target: 'node',
    mode: 'none',
    entry: './src/extension/index.ts',
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: 'extension.js',
      libraryTarget: 'commonjs2'
    },
    externals: {
      vscode: 'commonjs vscode'
    },
    resolve: {
      extensions: ['.ts', '.js']
    },
    module: {
      rules: [
        {
          test: /\.ts$/,
          exclude: /node_modules/,
          use: [
            {
              loader: 'ts-loader',
              options: {
                configFile: 'tsconfig.json'
              }
            }
          ]
        }
      ]
    },
    devtool: 'nosources-source-map',
    infrastructureLogging: {
      level: 'log'
    }
  },
  // MCP Server bundle
  {
    target: 'node',
    mode: 'none',
    entry: './src/mcp/server.ts',
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: 'mcp-server.js',
      libraryTarget: 'commonjs2'
    },
    externals: {
      fs: 'commonjs fs',
      path: 'commonjs path',
      os: 'commonjs os'
    },
    resolve: {
      extensions: ['.ts', '.js'],
      fallback: {
        "fs": false,
        "path": false,
        "os": false
      }
    },
    module: {
      rules: [
        {
          test: /\.ts$/,
          exclude: /node_modules/,
          use: [
            {
              loader: 'ts-loader',
              options: {
                configFile: 'tsconfig.json'
              }
            }
          ]
        }
      ]
    },
    devtool: 'nosources-source-map'
  }
];