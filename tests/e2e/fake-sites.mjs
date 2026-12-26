/**
 * Loaded before a test server starts (NODE_OPTIONS=--import). Every made-up site under example.com is one small server that
 * the test runs, at FAKE_SITES. All the checks of the product stay in front of it: only the name lookup and the wire are ours.
 */
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';

const { hostname, port } = new URL(process.env.FAKE_SITES);
const lookup = dns.lookup, request = https.request;
dns.lookup = async (host, options) => (host.endsWith('.example.com') ? [{ address: '23.45.67.89', family: 4 }] : lookup(host, options));
https.request = (options, ...rest) => (options?.host?.endsWith?.('.example.com') ? http.request({ host: hostname, port, path: options.path, headers: { ...options.headers, host: options.host }, signal: options.signal, agent: false }) : request(options, ...rest));
syncBuiltinESMExports();
