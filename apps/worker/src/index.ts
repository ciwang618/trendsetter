export default {
	async fetch(_request, env): Promise<Response> {
		const row = await env.DB.prepare("SELECT 1 AS ok").first();
		return Response.json(row);
	},
} satisfies ExportedHandler<Env>;
