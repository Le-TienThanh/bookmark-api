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
	createdAt?: string;
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		const path = url.pathname;
		const method = request.method;
		// GET /bookmarks - list all
		if (path === '/bookmarks' && method === 'GET') {
			return listBookmarks(env);
		}

		// POST /bookmarks - create
		if (path === '/bookmarks' && method === 'POST') {
			return createBookmark(request, env);
		}

		// Match /bookmarks/:id pattern (used by both GET and DELETE below)
		const match = path.match(/^\/bookmarks\/([a-zA-Z0-9_-]+)$/);

		// GET /bookmarks/:id - get one
		if (match && method === 'GET') {
			return getBookmark(match[1], env);
		}

		// PUT /bookmarks/:id - update one
		// ---------challenge 2
		// if (match && method === 'PUT') {
		// 	return updateBookmark(match[1], request);
		// }

		// DELETE /bookmarks/:id - delete one
		if (match && method === 'DELETE') {
			return deleteBookmark(match[1], env);
		}

		// Fallback
		if (path === '/') {
			return Response.json({
				name: 'Bookmark API',
				version: '2.0.0',
				storage: 'Workers KV',
				endpoints: ['GET /bookmarks', 'POST /bookmarks', 'GET /bookmarks/:id', 'DELETE /bookmarks/:id'],
			});
		}
		return Response.json({ error: 'Not Found' }, { status: 404 });
	},
} satisfies ExportedHandler<Env>;

async function listBookmarks(env: Env): Promise<Response> {
	const keys = await env.BOOKMARKS.list();
	const all: Bookmark[] = [];
	
	for (const key of keys.keys) {
		const value = await env.BOOKMARKS.get<Bookmark>(key.name, 'json');
		if (value) {
			all.push(value);
		}
	}
	return Response.json({
		bookmarks: all,
		count: all.length,
	});
}

async function createBookmark(request: Request, env: Env): Promise<Response> {
	let body: {
		url?: string;
		title?: string;
	};

	try {
		body = (await request.json()) as {
			url?: string;
			title?: string;
		};
	} catch (error) {
		return Response.json({
			error: 'Invalid JSON in request body',
			status: 400,
		});
	}
	if (!body.url || !body.title) {
		return Response.json(
			{
				error: 'Missing url or title in request body',
			},
			{
				status: 400,
			},
		);
	}
	const id = crypto.randomUUID().slice(0, 8);
	const bookmark: Bookmark = {
		id,
		url: body.url,
		title: body.title,
		createdAt: new Date().toISOString(),
	};
	await env.BOOKMARKS.put(id, JSON.stringify(bookmark));

	return Response.json(bookmark, { status: 201 });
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

async function getBookmark(id: string, env: Env): Promise<Response> {
	const bookmark = await env.BOOKMARKS.get<Bookmark>(id, 'json');
	if (!bookmark) {
		return Response.json({ error: 'Bookmark not found' }, { status: 404 });
	}
	return Response.json(bookmark);
}

async function deleteBookmark(id: string, env: Env): Promise<Response> {
	const existing = await env.BOOKMARKS.get(id);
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
	await env.BOOKMARKS.delete(id);
	return Response.json({
		message: 'Bookmark deleted successfully',
	})
}
