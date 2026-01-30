const http = require('http');
const net = require('net');
const { WebSocket, WebSocketServer } = require('ws');
const crypto = require('crypto');

const PORT = process.env.PORT || 8000;
const UUID = process.env.UUID || 'a2056d0d-c98e-4aeb-9aab-37f64edd5710';
const WSPATH = '/' + UUID.slice(0, 8);

const httpServer = http.createServer((req, res) => {
    console.log(`[HTTP] ${req.method} ${req.url}`);
    
    if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
<!DOCTYPE html>
<html>
<head><title>WebSocket Test</title></head>
<body>
<h1>WebSocket Debug Test</h1>
<p>WS Path: <code>${WSPATH}</code></p>
<p>UUID: <code>${UUID}</code></p>
<h2>Test Links:</h2>
<ul>
    <li><a href="/test-ws-echo">/test-ws-echo</a> - WebSocket echo test page</li>
    <li><a href="/test-ws-binary">/test-ws-binary</a> - WebSocket binary test page</li>
</ul>
<h2>WebSocket Endpoints:</h2>
<ul>
    <li><code>ws://host${WSPATH}</code> - Proxy endpoint (VLESS/Trojan/etc)</li>
    <li><code>ws://host/echo</code> - Echo test endpoint</li>
</ul>
<h2>Server Logs:</h2>
<pre id="logs">Check container logs for detailed output</pre>
</body>
</html>
        `);
        return;
    }
    
    if (req.url === '/test-ws-echo') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
<!DOCTYPE html>
<html>
<head><title>WS Echo Test</title></head>
<body>
<h1>WebSocket Echo Test</h1>
<div id="status">Connecting...</div>
<div id="log" style="white-space:pre;font-family:monospace;background:#eee;padding:10px;max-height:400px;overflow:auto;"></div>
<script>
const log = (msg) => { 
    document.getElementById('log').textContent += new Date().toISOString() + ' ' + msg + '\\n';
    console.log(msg);
};
const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
const ws = new WebSocket(protocol + '//' + location.host + '/echo');
ws.onopen = () => { 
    document.getElementById('status').textContent = 'Connected!';
    log('Connected'); 
    ws.send('Hello from browser');
    log('Sent: Hello from browser');
};
ws.onmessage = (e) => log('Received: ' + e.data);
ws.onclose = (e) => { 
    document.getElementById('status').textContent = 'Closed';
    log('Closed: code=' + e.code + ' reason=' + e.reason); 
};
ws.onerror = (e) => log('Error: ' + e.message);
</script>
</body>
</html>
        `);
        return;
    }
    
    if (req.url === '/test-ws-binary') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
<!DOCTYPE html>
<html>
<head><title>WS Binary Test</title></head>
<body>
<h1>WebSocket Binary Test</h1>
<div id="status">Connecting...</div>
<div id="log" style="white-space:pre;font-family:monospace;background:#eee;padding:10px;max-height:400px;overflow:auto;"></div>
<script>
const log = (msg) => { 
    document.getElementById('log').textContent += new Date().toISOString() + ' ' + msg + '\\n';
};
const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
const ws = new WebSocket(protocol + '//' + location.host + '/echo');
ws.binaryType = 'arraybuffer';
ws.onopen = () => { 
    document.getElementById('status').textContent = 'Connected!';
    log('Connected (binary mode)'); 
    // Send binary data similar to VLESS header
    const data = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);
    ws.send(data);
    log('Sent binary: ' + Array.from(data).map(b => b.toString(16).padStart(2,'0')).join(' '));
};
ws.onmessage = (e) => {
    if (e.data instanceof ArrayBuffer) {
        const arr = new Uint8Array(e.data);
        log('Received binary (' + arr.length + ' bytes): ' + Array.from(arr.slice(0,20)).map(b => b.toString(16).padStart(2,'0')).join(' ') + (arr.length > 20 ? '...' : ''));
    } else {
        log('Received text: ' + e.data);
    }
};
ws.onclose = (e) => { 
    document.getElementById('status').textContent = 'Closed';
    log('Closed: code=' + e.code + ' reason=' + e.reason); 
};
ws.onerror = (e) => log('Error');
</script>
</body>
</html>
        `);
        return;
    }
    
    res.writeHead(404);
    res.end('Not Found');
});

const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws, req) => {
    const url = req.url || '';
    console.log(`[WS] New connection: ${url}`);
    console.log(`[WS] Headers:`, JSON.stringify(req.headers, null, 2));
    
    if (url === '/echo') {
        console.log('[WS:echo] Echo mode');
        ws.on('message', (data, isBinary) => {
            console.log(`[WS:echo] Received ${isBinary ? 'binary' : 'text'}: ${data.length} bytes`);
            if (isBinary) {
                console.log(`[WS:echo] Binary hex: ${Buffer.from(data).toString('hex').slice(0, 100)}`);
            }
            // Echo back
            ws.send(data, { binary: isBinary });
            console.log(`[WS:echo] Echoed back`);
        });
        ws.on('close', (code, reason) => {
            console.log(`[WS:echo] Closed: code=${code} reason=${reason}`);
        });
        ws.on('error', (err) => {
            console.log(`[WS:echo] Error: ${err.message}`);
        });
        return;
    }
    
    if (url.startsWith(WSPATH)) {
        console.log('[WS:proxy] Proxy mode - waiting for first message');
        
        ws.once('message', (msg) => {
            console.log(`[WS:proxy] First message received: ${msg.length} bytes`);
            console.log(`[WS:proxy] Hex dump: ${Buffer.from(msg).toString('hex').slice(0, 200)}`);
            
            // Try to detect protocol
            if (msg.length > 0) {
                const firstByte = msg[0];
                console.log(`[WS:proxy] First byte: 0x${firstByte.toString(16)}`);
                
                if (firstByte === 0x00 && msg.length > 17) {
                    console.log('[WS:proxy] Looks like VLESS');
                    // Simple VLESS test - try to connect to target
                    try {
                        const uuid = Buffer.from(msg.slice(1, 17));
                        console.log(`[WS:proxy] UUID bytes: ${uuid.toString('hex')}`);
                        
                        let i = 18 + msg[17];
                        const port = msg.readUInt16BE(i);
                        i += 2;
                        const atyp = msg[i];
                        i += 1;
                        
                        let host;
                        if (atyp === 1) {
                            host = `${msg[i]}.${msg[i+1]}.${msg[i+2]}.${msg[i+3]}`;
                            i += 4;
                        } else if (atyp === 2) {
                            const len = msg[i];
                            host = msg.slice(i+1, i+1+len).toString();
                            i += 1 + len;
                        }
                        
                        console.log(`[WS:proxy] Target: ${host}:${port}`);
                        
                        // Try TCP connection
                        const remote = net.connect({ host, port }, () => {
                            console.log(`[WS:proxy] Connected to ${host}:${port}`);
                            ws.send(Buffer.from([msg[0], 0])); // VLESS response
                            console.log('[WS:proxy] Sent VLESS response header');
                            
                            // Forward remaining data
                            if (i < msg.length) {
                                remote.write(msg.slice(i));
                                console.log(`[WS:proxy] Forwarded ${msg.length - i} bytes to remote`);
                            }
                            
                            // Pipe data
                            remote.on('data', (data) => {
                                console.log(`[WS:proxy] Remote -> Client: ${data.length} bytes`);
                                if (ws.readyState === WebSocket.OPEN) {
                                    ws.send(data);
                                }
                            });
                            
                            ws.on('message', (data) => {
                                console.log(`[WS:proxy] Client -> Remote: ${data.length} bytes`);
                                if (!remote.destroyed) {
                                    remote.write(data);
                                }
                            });
                        });
                        
                        remote.on('error', (err) => {
                            console.log(`[WS:proxy] Remote error: ${err.message}`);
                            ws.close();
                        });
                        
                        remote.on('close', () => {
                            console.log('[WS:proxy] Remote closed');
                            ws.close();
                        });
                        
                        ws.on('close', () => {
                            console.log('[WS:proxy] WebSocket closed');
                            remote.destroy();
                        });
                        
                    } catch (e) {
                        console.log(`[WS:proxy] Parse error: ${e.message}`);
                        ws.close();
                    }
                } else {
                    console.log('[WS:proxy] Unknown protocol, closing');
                    ws.close();
                }
            }
        });
        
        ws.on('error', (err) => {
            console.log(`[WS:proxy] Error: ${err.message}`);
        });
        
        return;
    }
    
    console.log(`[WS] Unknown path: ${url}, closing`);
    ws.close();
});

httpServer.listen(PORT, () => {
    console.log(`\n========================================`);
    console.log(`  WebSocket Debug Server`);
    console.log(`========================================`);
    console.log(`  Port: ${PORT}`);
    console.log(`  WS Path: ${WSPATH}`);
    console.log(`  UUID: ${UUID}`);
    console.log(`========================================\n`);
});
