import { describe, expect, it } from "vitest"
import {
  confirmSubmission,
  releaseReservation,
  reserveSubmission,
} from "../dedup.js"
import { createMemoryRedis } from "./helpers.js"

describe("dedup reservations", () => {
  it("reserves atomically and rejects concurrent twins", async () => {
    const redis = createMemoryRedis()
    const key = "contact:dedup:fp1"

    const first = await reserveSubmission(redis, {
      key,
      reservationId: "r1",
      pendingTtlSeconds: 120,
    })
    const second = await reserveSubmission(redis, {
      key,
      reservationId: "r2",
      pendingTtlSeconds: 120,
    })

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(false)
    expect(second.conflict).toBe(true)
  })

  it("confirms pending to sent for owner only", async () => {
    const redis = createMemoryRedis()
    const key = "contact:dedup:fp2"
    await reserveSubmission(redis, {
      key,
      reservationId: "r1",
      pendingTtlSeconds: 120,
    })

    const foreign = await confirmSubmission(redis, {
      key,
      reservationId: "other",
      sentTtlSeconds: 86400,
    })
    expect(foreign.owned).toBe(false)

    const owned = await confirmSubmission(redis, {
      key,
      reservationId: "r1",
      sentTtlSeconds: 86400,
    })
    expect(owned.ok).toBe(true)

    const raw = JSON.parse(await redis.get(key))
    expect(raw.status).toBe("sent")
  })

  it("releases only the owning pending reservation", async () => {
    const redis = createMemoryRedis()
    const key = "contact:dedup:fp3"
    await reserveSubmission(redis, {
      key,
      reservationId: "owner",
      pendingTtlSeconds: 120,
    })

    const foreign = await releaseReservation(redis, {
      key,
      reservationId: "intruder",
    })
    expect(foreign.released).toBe(false)
    expect(foreign.reason).toBe("not_owner")
    expect(await redis.get(key)).toBeTruthy()

    const owned = await releaseReservation(redis, {
      key,
      reservationId: "owner",
    })
    expect(owned.released).toBe(true)
    expect(await redis.get(key)).toBeNull()
  })

  it("allows a new reservation after pending expiry", async () => {
    const redis = createMemoryRedis()
    const key = "contact:dedup:fp4"
    await reserveSubmission(redis, {
      key,
      reservationId: "r1",
      pendingTtlSeconds: 1,
    })
    redis.expireNow(key)

    const again = await reserveSubmission(redis, {
      key,
      reservationId: "r2",
      pendingTtlSeconds: 120,
    })
    expect(again.ok).toBe(true)
  })

  it("does not release a sent reservation", async () => {
    const redis = createMemoryRedis()
    const key = "contact:dedup:fp5"
    await reserveSubmission(redis, {
      key,
      reservationId: "r1",
      pendingTtlSeconds: 120,
    })
    await confirmSubmission(redis, {
      key,
      reservationId: "r1",
      sentTtlSeconds: 86400,
    })

    const result = await releaseReservation(redis, {
      key,
      reservationId: "r1",
    })
    expect(result.released).toBe(false)
    expect(result.reason).toBe("already_sent")
  })
})
