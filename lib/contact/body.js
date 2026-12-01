/**
 * Read request body with a hard byte cap, independent of Content-Length.
 * @param {Request} request
 * @param {number} maxBytes
 * @returns {Promise<{ ok: true, text: string, bytes: number } | { ok: false, reason: "too_large" | "empty" | "read_error" }>}
 */
export async function readBodyWithLimit(request, maxBytes) {
  try {
    // Prefer streaming when available so we can abort early.
    if (request.body && typeof request.body.getReader === "function") {
      const reader = request.body.getReader()
      const chunks = []
      let total = 0

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > maxBytes) {
          try {
            await reader.cancel()
          } catch {
            // ignore
          }
          return { ok: false, reason: "too_large" }
        }
        chunks.push(value)
      }

      if (total === 0) {
        // Some runtimes expose body but empty — fall through to text()
        const text = await request.text().catch(() => "")
        if (!text) return { ok: false, reason: "empty" }
        const bytes = new TextEncoder().encode(text).byteLength
        if (bytes > maxBytes) return { ok: false, reason: "too_large" }
        return { ok: true, text, bytes }
      }

      const merged = concatUint8(chunks, total)
      const text = new TextDecoder("utf-8").decode(merged)
      return { ok: true, text, bytes: total }
    }

    const buffer = await request.arrayBuffer()
    if (buffer.byteLength > maxBytes) {
      return { ok: false, reason: "too_large" }
    }
    if (buffer.byteLength === 0) {
      return { ok: false, reason: "empty" }
    }
    const text = new TextDecoder("utf-8").decode(buffer)
    return { ok: true, text, bytes: buffer.byteLength }
  } catch {
    return { ok: false, reason: "read_error" }
  }
}

function concatUint8(chunks, total) {
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}
