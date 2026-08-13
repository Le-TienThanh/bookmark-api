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

}

const bookmarks: Map<string, Bookmark> = new Map();


export default {
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname !== '/') {
			return new Response(
				JSON.stringify({
					error: 'Not Found',
				}),
				{
					status: 404,
					headers: {
						'content-type': 'application/json',
					},
				},
			);
		}
		const response = {
			message: 'Hello World!',
			timestamp: new Date().toISOString(),
			region: request.cf?.region || 'unknown',
		};
		return new Response(JSON.stringify(response), {
			status: 200,
			headers: {
				'content-type': 'application/json',
			},
		});
	},
} satisfies ExportedHandler<Env>;
