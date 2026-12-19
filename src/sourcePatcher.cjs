const fs = require('node:fs');
const path = require('node:path');

function applyPatches(source, patches) {
	const applied = [];
	const failed = [];
	let result = source;
	for (const patch of patches) {
		if (!result.includes(patch.find)) continue;
		const next = result.replace(patch.match, patch.replace);
		(next === result ? failed : applied).push(patch.name);
		result = next;
	}
	return { source: result, applied, failed };
}

function isValidPatch(patch) {
	return (
		typeof patch?.find === 'string' &&
		(typeof patch.match === 'string' || patch.match instanceof RegExp) &&
		(typeof patch.replace === 'string' || typeof patch.replace === 'function')
	);
}

function loadPatches(dir, log) {
	return fs
		.readdirSync(dir)
		.filter((file) => file.endsWith('.patch.cjs'))
		.sort()
		.flatMap((file) => {
			try {
				const patches = require(path.join(dir, file));
				return patches.filter((patch, index) => {
					const valid = isValidPatch(patch);
					if (!valid) log('invalid patch', file, index);
					return valid;
				}).map((patch) => ({ ...patch, name: patch.name ?? file }));
			} catch (error) {
				log('patch file failed', file, error?.stack ?? error);
				return [];
			}
		});
}

// ponytail: assumes no SRI hashes on the desktop renderer (withIntegrity is off there); if they appear, strip integrity attributes from the index response here
function wrapHandler(handler, patches, log) {
	return async (request) => {
		const response = await handler(request);
		const type = response.headers.get('content-type') ?? '';
		if (request.method !== 'GET' || !response.ok || !/javascript/.test(type) || patches.length === 0) return response;
		const { source, applied, failed } = applyPatches(await response.text(), patches);
		if (applied.length || failed.length) log('patched', request.url, 'applied', applied.join(',') || '-', 'failed', failed.join(',') || '-');
		const headers = new Headers(response.headers);
		headers.set('Content-Length', String(Buffer.byteLength(source)));
		return new Response(source, { status: response.status, statusText: response.statusText, headers });
	};
}

module.exports = { applyPatches, loadPatches, wrapHandler };
