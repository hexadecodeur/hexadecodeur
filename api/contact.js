import { handleContactPost } from "../lib/contact/handler.js"

export async function POST(request) {
  return handleContactPost(request)
}

export function GET() {
  return Response.json({ error: "Méthode non autorisée." }, { status: 405 })
}
