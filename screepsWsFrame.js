const tls = require('tls');
const net = require('net');
const crypto = require('crypto');

function openRawWebSocket(options, onOpen, onMessage, onClose, onError) {
    const { host, port, useHttp } = options;
    const sessionId = crypto.randomBytes(4).toString('hex');
    const sockJsPath = `/socket/000/${sessionId}/websocket`;
    const defaultPort = useHttp ? 21025 : 443;
    const portPart = Number(port) === defaultPort ? '' : `:${port}`;
    const proto = useHttp ? 'ws' : 'wss';
    const fullUrl = `${proto}://${host}${portPart}${sockJsPath}`;

    // 1. Prefer Node 22+ native WebSocket if available (handles large multi-chunk frames natively)
    if (typeof WebSocket !== 'undefined') {
        console.log(`[WS] Opening native WebSocket to ${fullUrl}`);
        const nativeWs = new WebSocket(fullUrl);
        nativeWs.addEventListener('open', () => onOpen());
        nativeWs.addEventListener('message', (ev) => {
            const text = typeof ev.data === 'string' ? ev.data : String(ev.data);
            onMessage(text);
        });
        nativeWs.addEventListener('close', (ev) => {
            console.warn(`[WS] Native socket closed (code ${ev.code})`);
            onClose();
        });
        nativeWs.addEventListener('error', () => {
            onError(new Error(`Native WebSocket failed connecting to ${fullUrl}`));
        });
        return {
            send: (txt) => { if (nativeWs.readyState === 1) nativeWs.send(txt); },
            close: () => { try { nativeWs.close(); } catch (_) {} }
        };
    }

    // 2. Fallback RFC 6455 frame transport for older Node versions
    console.log(`[WS] Opening raw TLS/TCP WebSocket to ${fullUrl}`);
    const wsKey = crypto.randomBytes(16).toString('base64');
    const connectOpts = { host, port, servername: host };
    const socket = useHttp ? net.connect(connectOpts) : tls.connect(connectOpts);

    let upgraded = false;
    let rxBuffer = Buffer.alloc(0);

    const sendFrame = (text) => {
        if (socket.destroyed) return;
        const payload = Buffer.from(text, 'utf8');
        const mask = crypto.randomBytes(4);
        const len = payload.length;
        let header;

        if (len < 126) {
            header = Buffer.alloc(6);
            header.writeUInt8(0x81, 0);
            header.writeUInt8(0x80 | len, 1);
            mask.copy(header, 2);
        } else if (len < 65536) {
            header = Buffer.alloc(8);
            header.writeUInt8(0x81, 0);
            header.writeUInt8(0x80 | 126, 1);
            header.writeUInt16BE(len, 2);
            mask.copy(header, 4);
        } else {
            header = Buffer.alloc(14);
            header.writeUInt8(0x81, 0);
            header.writeUInt8(0x80 | 127, 1);
            header.writeBigUInt64BE(BigInt(len), 2);
            mask.copy(header, 10);
        }

        const masked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) {
            masked.writeUInt8(payload.readUInt8(i) ^ mask.readUInt8(i % 4), i);
        }
        socket.write(Buffer.concat(Array.of(header, masked)));
    };

    const parseFrames = () => {
        while (rxBuffer.length >= 2) {
            const firstByte = rxBuffer.readUInt8(0);
            const secondByte = rxBuffer.readUInt8(1);
            const opcode = firstByte & 0x0f;
            const isMasked = (secondByte & 0x80) !== 0;
            let payloadLen = secondByte & 0x7f;
            let offset = 2;

            if (payloadLen === 126) {
                if (rxBuffer.length < 4) return;
                payloadLen = rxBuffer.readUInt16BE(2);
                offset = 4;
            } else if (payloadLen === 127) {
                if (rxBuffer.length < 10) return;
                payloadLen = Number(rxBuffer.readBigUInt64BE(2));
                offset = 10;
            }

            if (isMasked) offset += 4;
            if (rxBuffer.length < offset + payloadLen) return;

            const payload = rxBuffer.subarray(offset, offset + payloadLen);
            rxBuffer = rxBuffer.subarray(offset + payloadLen);

            if (opcode === 0x08) {
                socket.end();
                return;
            }
            if (opcode === 0x09) {
                const pong = Buffer.from(Array.of(0x8a, 0x80, 0, 0, 0, 0));
                socket.write(pong);
                continue;
            }
            if (opcode === 0x01 || opcode === 0x00) {
                onMessage(payload.toString('utf8'));
            }
        }
    };

    const connectEvent = useHttp ? 'connect' : 'secureConnect';
    socket.on(connectEvent, () => {
        const reqLines = Array.of(
            `GET ${sockJsPath} HTTP/1.1`,
            `Host: ${host}`,
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${wsKey}`,
            'Sec-WebSocket-Version: 13',
            '',
            ''
        );
        socket.write(reqLines.join('\r\n'));
    });

    socket.on('data', (chunk) => {
        rxBuffer = Buffer.concat(Array.of(rxBuffer, chunk));
        if (!upgraded) {
            const headerEnd = rxBuffer.indexOf('\r\n\r\n');
            if (headerEnd === -1) return;
            const headerStr = rxBuffer.subarray(0, headerEnd).toString('utf8');
            if (!headerStr.startsWith('HTTP/1.1 101')) {
                const statusLine = headerStr.split('\r\n').at(0);
                console.error('[WS] Handshake failed:', statusLine);
                onError(new Error('WebSocket upgrade rejected: ' + statusLine));
                socket.destroy();
                return;
            }
            upgraded = true;
            rxBuffer = rxBuffer.subarray(headerEnd + 4);
            onOpen();
        }
        parseFrames();
    });

    socket.on('close', () => onClose());
    socket.on('error', (err) => onError(err));

    return {
        send: sendFrame,
        close: () => { try { socket.destroy(); } catch (_) {} }
    };
}

module.exports = {
    openRawWebSocket
};
