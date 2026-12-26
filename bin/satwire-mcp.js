#!/usr/bin/env node
'use strict';

// SatWire MCP Server (stdio, JSON-RPC 2.0, zero external dependencies).
// Connects AI agents to https://satwire.io to estimate fees, create Lightning or
// on-chain Bitcoin OP_RETURN orders (text or SHA-256 hashes), poll order status,
// and browse the public on-chain message wall.

const readline = require('readline');

const BASE_URL = (process.env.SATWIRE_BASE_URL || 'https://satwire.io').replace(/\/+$/, '');
const SERVER_INFO = { name: 'satwire-mcp', version: '1.1.0' };
const PROTOCOL_VERSION = '2024-11-05';
const SERVICE_FEE_SATS = 3000;
const MIN_FEE_RATE = 2;

const TOOLS = [
    {
        name: 'satwire_get_limits',
        title: 'Get SatWire Limits & Pricing Config',
        description: 'Fetch current SatWire (satwire.io) byte limits for text and images, minimum/maximum fee rate (sat/vB), flat service fee (3,000 sats), and Lightning Network availability.',
        inputSchema: {
            type: 'object',
            properties: {},
            additionalProperties: false,
        },
        annotations: {
            title: 'Get SatWire Limits & Pricing Config',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    },
    {
        name: 'satwire_estimate_price',
        title: 'Estimate OP_RETURN Price in Sats',
        description: 'Estimate the total cost in satoshis to publish a UTF-8 text message or SHA-256 hex digest in a Bitcoin OP_RETURN output via SatWire, before creating an order.',
        inputSchema: {
            type: 'object',
            properties: {
                message: {
                    type: 'string',
                    description: 'UTF-8 message or SHA-256 file hash to embed in OP_RETURN (1 to 1,000 bytes).',
                },
                feeRate: {
                    type: 'number',
                    description: 'Bitcoin network fee rate in sat/vB (minimum 2). Defaults to 2.',
                },
                paymentMethod: {
                    type: 'string',
                    enum: ['lightning', 'onchain'],
                    description: 'Payment rail. Lightning adds a 4 vB treasury safety margin and broadcasts within seconds. Defaults to "lightning".',
                },
                targetAddress: {
                    type: 'string',
                    description: 'Optional recipient Bitcoin address to send sats to in the same transaction.',
                },
                amountToSend: {
                    type: 'number',
                    description: 'Optional sats to send to targetAddress (must clear script dust limit: 546 sats for 1../3../42-char bc1q.., 573 sats for 62-char bc1q.. or bc1p..).',
                },
            },
            required: ['message'],
            additionalProperties: false,
        },
        annotations: {
            title: 'Estimate OP_RETURN Price in Sats',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    },
    {
        name: 'satwire_create_order',
        title: 'Create Bitcoin OP_RETURN Order',
        description: 'Create a real SatWire order on https://satwire.io to permanently publish a message or SHA-256 hash into the Bitcoin blockchain via OP_RETURN. Returns a Lightning BOLT11 invoice or one-off Bitcoin address, exact satoshi amount, and requestId.',
        inputSchema: {
            type: 'object',
            properties: {
                message: {
                    type: 'string',
                    description: 'UTF-8 text or SHA-256 digest to embed in OP_RETURN (1 to 1,000 bytes). Permanent and public once broadcast.',
                },
                paymentMethod: {
                    type: 'string',
                    enum: ['lightning', 'onchain'],
                    description: '"lightning" (instant broadcast after payment) or "onchain" (broadcast after 1 confirmation). Defaults to "lightning".',
                },
                feeRate: {
                    type: 'number',
                    description: 'Fee rate in sat/vB (minimum 2). Defaults to 2.',
                },
                isPublic: {
                    type: 'boolean',
                    description: 'Whether to list the message on the SatWire public wall (https://satwire.io/). Note: the Bitcoin transaction itself is always public on-chain. Defaults to false.',
                },
                targetAddress: {
                    type: 'string',
                    description: 'Optional Bitcoin address to receive sats alongside the OP_RETURN output.',
                },
                amountToSend: {
                    type: 'number',
                    description: 'Optional satoshis to send to targetAddress (0 or >= dust limit for that address type).',
                },
                lnRefundAddress: {
                    type: 'string',
                    description: 'Optional Lightning address (user@domain) for automatic refund if a Lightning-paid order fails to broadcast.',
                },
            },
            required: ['message'],
            additionalProperties: false,
        },
        annotations: {
            title: 'Create Bitcoin OP_RETURN Order',
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    },
    {
        name: 'satwire_get_order_status',
        title: 'Check SatWire Order Status',
        description: 'Poll payment and Bitcoin broadcast status for an existing SatWire requestId. Returns status, opReturnTxId once broadcast, and block explorer / SatWire permalink URLs.',
        inputSchema: {
            type: 'object',
            properties: {
                requestId: {
                    type: 'string',
                    description: 'The requestId returned by satwire_create_order.',
                },
            },
            required: ['requestId'],
            additionalProperties: false,
        },
        annotations: {
            title: 'Check SatWire Order Status',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    },
    {
        name: 'satwire_list_public_wall',
        title: 'List Public On-Chain Messages',
        description: 'List recent public Bitcoin OP_RETURN messages published through SatWire (https://satwire.io/api/wall).',
        inputSchema: {
            type: 'object',
            properties: {
                limit: {
                    type: 'number',
                    description: 'Maximum number of messages to return (1 to 50). Defaults to 10.',
                },
            },
            additionalProperties: false,
        },
        annotations: {
            title: 'List Public On-Chain Messages',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    },
];

function opReturnOutputVBytes(byteLen) {
    const pushPrefix = byteLen <= 75 ? 1 : byteLen <= 255 ? 2 : 3;
    const scriptLen = 1 + pushPrefix + byteLen;
    const varintLen = scriptLen < 253 ? 1 : 3;
    return 8 + varintLen + scriptLen;
}

function recipientSizing(address) {
    const a = String(address || '').trim();
    if (!a) return { vbytes: 0, dust: 0, type: 'none' };
    const lower = a.toLowerCase();
    if (lower.startsWith('bc1p')) return { vbytes: 43, dust: 573, type: 'P2TR' };
    if (lower.startsWith('bc1q') && a.length >= 60) return { vbytes: 43, dust: 573, type: 'P2WSH' };
    if (lower.startsWith('bc1q')) return { vbytes: 31, dust: 546, type: 'P2WPKH' };
    if (a.startsWith('3')) return { vbytes: 32, dust: 546, type: 'P2SH' };
    return { vbytes: 34, dust: 546, type: 'P2PKH' };
}

async function apiJson(path, options = {}) {
    const url = `${BASE_URL}${path}`;
    const res = await fetch(url, {
        ...options,
        headers: {
            Accept: 'application/json',
            'User-Agent': `satwire-mcp/${SERVER_INFO.version}`,
            ...(options.headers || {}),
        },
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!res.ok) {
        const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
        throw new Error(`SatWire API error (${res.status}): ${msg}`);
    }
    return data;
}

async function callTool(name, args = {}) {
    if (name === 'satwire_get_limits') {
        const limits = await apiJson('/api/config/limits');
        return {
            service: 'SatWire',
            url: BASE_URL,
            serviceFeeSats: SERVICE_FEE_SATS,
            ...limits,
        };
    }

    if (name === 'satwire_estimate_price') {
        const message = String(args.message || '');
        const byteLen = Buffer.byteLength(message, 'utf8');
        if (byteLen === 0) throw new Error('message must not be empty');
        if (byteLen > 1000) throw new Error(`message is ${byteLen} bytes, exceeding the 1,000-byte text limit`);
        const feeRate = Math.max(MIN_FEE_RATE, Math.floor(Number(args.feeRate || MIN_FEE_RATE)));
        const paymentMethod = args.paymentMethod === 'onchain' ? 'onchain' : 'lightning';
        const recip = recipientSizing(args.targetAddress);
        const amountToSend = args.targetAddress ? Math.floor(Number(args.amountToSend || 0)) : 0;
        if (args.targetAddress && amountToSend > 0 && amountToSend < recip.dust) {
            throw new Error(`amountToSend (${amountToSend} sats) is below the ${recip.dust}-sat dust limit for ${recip.type}`);
        }
        const baseVBytes = 110 + opReturnOutputVBytes(byteLen) + (amountToSend > 0 ? recip.vbytes : 0);
        const estimatedVBytes = baseVBytes + (paymentMethod === 'lightning' ? 4 : 0);
        const networkFeeSats = estimatedVBytes * feeRate;
        const totalSats = SERVICE_FEE_SATS + networkFeeSats + amountToSend;
        return {
            messageBytes: byteLen,
            paymentMethod,
            feeRateSatPerVB: feeRate,
            estimatedVBytes,
            serviceFeeSats: SERVICE_FEE_SATS,
            networkFeeSats,
            amountToSendSats: amountToSend,
            estimatedTotalSats: totalSats,
            note: 'Approximate local quote; satwire_create_order returns the authoritative server invoice/address amount.',
        };
    }

    if (name === 'satwire_create_order') {
        const message = String(args.message || '');
        if (!message.trim()) throw new Error('message must not be empty');
        const body = {
            message,
            paymentMethod: args.paymentMethod === 'onchain' ? 'onchain' : 'lightning',
            feeRate: Math.max(MIN_FEE_RATE, Math.floor(Number(args.feeRate || MIN_FEE_RATE))),
            isPublic: Boolean(args.isPublic),
        };
        if (args.targetAddress) {
            body.targetAddress = String(args.targetAddress).trim();
            body.amountToSend = Math.floor(Number(args.amountToSend || 0));
        }
        if (args.lnRefundAddress) {
            body.lnRefundAddress = String(args.lnRefundAddress).trim();
        }
        const created = await apiJson('/api/message-request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        return {
            ...created,
            statusEndpoint: created.requestId ? `${BASE_URL}/api/request-status/${created.requestId}` : undefined,
        };
    }

    if (name === 'satwire_get_order_status') {
        const id = String(args.requestId || '').trim();
        if (!id) throw new Error('requestId is required');
        const status = await apiJson(`/api/request-status/${encodeURIComponent(id)}`);
        const txid = status.opReturnTxId || null;
        return {
            ...status,
            mempoolUrl: txid ? `https://mempool.space/tx/${txid}` : null,
            satwirePermalink: txid && status.isPublic ? `${BASE_URL}/m/${txid}` : null,
        };
    }

    if (name === 'satwire_list_public_wall') {
        const limit = Math.min(50, Math.max(1, Math.floor(Number(args.limit || 10))));
        const wall = await apiJson('/api/wall');
        const list = Array.isArray(wall.messages) ? wall.messages : (Array.isArray(wall) ? wall : []);
        return {
            total: list.length,
            messages: list.slice(0, limit).map((m) => ({
                txid: m.opReturnTxId,
                kind: m.payloadKind || 'text',
                message: m.payloadKind === 'image' ? '[on-chain image]' : m.message,
                publishedAt: m.publishedAt,
                votes: m.votes || 0,
                permalink: m.opReturnTxId ? `${BASE_URL}/m/${m.opReturnTxId}` : null,
            })),
        };
    }

    throw new Error(`Unknown tool: ${name}`);
}

function send(obj) {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const { id, method, params } = msg;

    // Notifications carry no id and expect no reply.
    if (id === undefined || id === null) return;

    try {
        if (method === 'initialize') {
            return send({
                jsonrpc: '2.0',
                id,
                result: {
                    protocolVersion: (params && params.protocolVersion) || PROTOCOL_VERSION,
                    capabilities: { tools: {} },
                    serverInfo: SERVER_INFO,
                },
            });
        }
        if (method === 'ping') {
            return send({ jsonrpc: '2.0', id, result: {} });
        }
        if (method === 'tools/list') {
            return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
        }
        if (method === 'tools/call') {
            const toolName = params && params.name;
            const toolArgs = (params && params.arguments) || {};
            try {
                const output = await callTool(toolName, toolArgs);
                return send({
                    jsonrpc: '2.0',
                    id,
                    result: {
                        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
                    },
                });
            } catch (err) {
                return send({
                    jsonrpc: '2.0',
                    id,
                    result: {
                        isError: true,
                        content: [{ type: 'text', text: err.message || String(err) }],
                    },
                });
            }
        }
        return send({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${method}` },
        });
    } catch (err) {
        return send({
            jsonrpc: '2.0',
            id,
            error: { code: -32603, message: err.message || 'Internal error' },
        });
    }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch (err) {
        process.stderr.write(`[satwire-mcp] invalid JSON: ${err.message}\n`);
        return;
    }
    handleMessage(parsed);
});
