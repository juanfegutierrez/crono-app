// Mock WebSocket for Node.js test environment
if (typeof global.WebSocket === 'undefined') {
  global.WebSocket = class WebSocket {
    constructor() {}
    send() {}
    close() {}
  } as any;
}
