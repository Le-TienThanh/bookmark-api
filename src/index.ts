/**
 * Welcome to Cloudflare Workers! This is your first worker.
 *
 * - Run `npm run dev` in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run `npm run deploy` to publish your worker
 *
 * Bind resources to your worker in `wrangler.jsonc`. After adding bindings, a type definition for the
 * `Env` object can be regenerated with `npm run cf-typegen`.
 *
 * Learn more at https://developers.cloudflare.com/workers/
 */
interface Bookmark {
	id: string;
	url: string;
	title: string;
	tags: string;
	summary: string;
	createdAt: string;
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		const path = url.pathname;
		const method = request.method;

		if (path === '/bookmarks' && method === 'GET') {
			return listBookmarks(env, url);
		}
		if (path === '/bookmarks' && method === 'POST') {
			return createBookmark(request, env);
		}
		const match = path.match(/^\/bookmarks\/([^/]+)$/);
		if (match && method === 'GET') {
			return getBookmark(match[1], env);
		}
		if (match && method === 'DELETE') {
			return deleteBookmark(match[1], env);
		}
		// Fallback
		if (path === '/') {
			return Response.json({
				name: 'Bookmark API',
				version: '4.0.0',
				storage: 'D1 + KV cache',
				ai: 'Workers AI (auto-summary)',
				endpoints: ['GET /bookmarks', 'GET /bookmarks?tag=docs', 'POST /bookmarks', 'GET /bookmarks/:id', 'DELETE /bookmarks/:id'],
			});
		}
		return Response.json({ error: 'Not Found' }, { status: 404 });
	},
} satisfies ExportedHandler<Env>;

async function generateSummary(title: string, url: string, env: Env): Promise<string> {
	try {
		const response = await env.AI.run(
			'@cf/meta/llama-3.1-8b-instruct-fast',
			{
				messages: [
					{
						role: 'system',
						content: `You are a helpful assistant that writes concise bookmark descriptions. 
		  				Respond with exactly one sentence, no more than 20 words.`,
					},
					{
						role: 'user',
						content: `Write a one-sentence description for this bookmark:\nTitle: ${title}\nURL: ${url}`,
					},
				],
			},
			{
				gateway: {
					id: 'bookmark-gateway',
					skipCache: false,
					cacheTtl: 86400, // Caches summaries for 24 hours
				},
			},
		);
		if (typeof response.response === 'string') {
			return response.response.trim() || '';
		}
	} catch (error) {
		console.error('AI summary failed: ', error);
	}
	return '';
}

async function listBookmarks(env: Env, url: URL): Promise<Response> {
	const tag = url.searchParams.get('tag');
	let results: Bookmark[] = [];
	if (tag) {
		const { results: row } = await env.DB.prepare(`SELECT * FROM bookmarks WHERE tags LIKE ? ORDER BY created_at DESC`)
			.bind(`%${tag}%`)
			.all<Bookmark>();
		results = row;
	} else {
		const { results: row } = await env.DB.prepare(`SELECT * FROM bookmarks ORDER BY created_at DESC`).all<Bookmark>();
		results = row;
	}
	return Response.json({
		bookmarks: results,
		count: results.length,
	});
}

async function createBookmark(request: Request, env: Env): Promise<Response> {
	let body: {
		url?: string;
		title?: string;
		tags?: string;
	};
	try {
		body = (await request.json()) as {
			url?: string;
			title?: string;
			tags?: string;
		};
	} catch (error) {
		return Response.json(
			{
				error: 'Invalid JSON in request body',
			},
			{
				status: 400,
			},
		);
	}
	if (!body.url || !body.title) {
		return Response.json(
			{
				error: 'Missing required fields: url, title',
			},
			{
				status: 400,
			},
		);
	}
	const id = crypto.randomUUID().slice(0, 8);
	const tags = body.tags || '';

	//generate AI summary
	const summary = await generateSummary(body.title, body.url, env);

	const result = await env.DB.prepare(
		`INSERT INTO bookmarks (id, url, title, tags, summary)
     VALUES (?, ?, ?, ?, ?)
     RETURNING *`,
	)
		.bind(id, body.url, body.title, tags, summary)
		.first<Bookmark>();
	if (!result) {
		return Response.json(
			{
				error: 'Failed to create bookmark',
			},
			{
				status: 500,
			},
		);
	}
	// Cache in KV for fast reads
	await env.BOOKMARKS.put(id, JSON.stringify(result), {
		expirationTtl: 3600,
	});
	return Response.json(result, { status: 201 });
}

// -------------challenge 2
// async function updateBookmark(id: string, request: Request): Promise<Response> {
// 	const bookmark = bookmarks.get(id);
// 	if (!bookmark) {
// 		return Response.json({ error: 'Bookmark not found' }, { status: 404 });
// 	}
// 	let body: {
// 		url?: string;
// 		title?: string;
// 	};
// 	try {
// 		body = (await request.json()) as {
// 			url?: string;
// 			title?: string;
// 		};
// 	} catch (error) {
// 		return Response.json({
// 			error: 'Invalid JSON in request body',
// 			status: 400,
// 		});
// 	}
// 	if (!body.url && !body.title) {
// 		return Response.json({ error: 'No fields provided to update' }, { status: 400 });
// 	}

// 	if (body.url) {
// 		bookmark.url = body.url;
// 	}
// 	if (body.title) {
// 		bookmark.title = body.title;
// 	}
// 	bookmarks.set(id, bookmark);
// 	return Response.json(bookmark, { status: 200 });

// }

// CHANGED: check KV cache first, fall back to D1
async function getBookmark(id: string, env: Env): Promise<Response> {
	// Try KV cache first
	const cached = await env.BOOKMARKS.get<Bookmark>(id, 'json');
	if (cached) {
		return Response.json({
			...cached,
			_cached: true,
		});
	}

	// Fall back to D1
	const bookmark = await env.DB.prepare('SELECT * FROM bookmarks WHERE id = ?').bind(id).first<Bookmark>();

	if (!bookmark) {
		return Response.json(
			{
				error: 'Bookmark not found',
			},
			{
				status: 404,
			},
		);
	}
	// Populate cache for next time
	await env.BOOKMARKS.put(id, JSON.stringify(bookmark), {
		expirationTtl: 3600,
	});
	return Response.json(bookmark);
}
// CHANGED: delete from D1 and invalidate KV cache
async function deleteBookmark(id: string, env: Env): Promise<Response> {
	const existing = await env.DB.prepare('SELECT id FROM bookmarks WHERE id = ?').bind(id).first();
	if (!existing) {
		return Response.json(
			{
				error: 'Bookmark not found',
			},
			{
				status: 404,
			},
		);
	}
	// Delete from D1
	await env.DB.prepare('DELETE FROM bookmarks WHERE id = ?').bind(id).run();
	// Invalidate KV cache
	await env.BOOKMARKS.delete(id);
	return Response.json({ message: 'Bookmark deleted' }, { status: 200 });
}
