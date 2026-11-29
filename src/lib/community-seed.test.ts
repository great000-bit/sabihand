import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { areaById, TRADES } from "./catalog";
import { SEED_ARTISANS, SEED_FEED_POSTS, SEED_REVIEWS } from "./community-seed";
import { containsContactInfo } from "./contact-guard";

describe("community seed integrity", () => {
  it("provides 24 artisan profiles covering every trade and 100 unique feed posts", () => {
    expect(SEED_ARTISANS.length).toBe(24);
    expect(SEED_FEED_POSTS.length).toBe(100);
    expect(new Set(SEED_ARTISANS.map((a) => a.id)).size).toBe(24);
    expect(new Set(SEED_ARTISANS.map((a) => a.ownerId)).size).toBe(24);
    expect(new Set(SEED_FEED_POSTS.map((p) => p.id)).size).toBe(100);

    const coveredTrades = new Set(SEED_ARTISANS.map((a) => a.trade));
    for (const t of TRADES) {
      expect(coveredTrades.has(t.id), `Missing trade ${t.id}`).toBe(true);
    }
  });

  it("uses valid Nigerian areas and existing local image files under public/", () => {
    const publicDir = path.resolve(process.cwd(), "public");

    for (const a of SEED_ARTISANS) {
      expect(a.areaIds.length).toBeGreaterThan(0);
      for (const areaId of a.areaIds) {
        expect(areaById(areaId), `Invalid artisan area ${areaId}`).toBeDefined();
      }
      if (a.photoId) {
        expect(fs.existsSync(path.join(publicDir, a.photoId)), `Missing photo ${a.photoId}`).toBe(true);
      }
      for (const item of a.portfolio) {
        expect(fs.existsSync(path.join(publicDir, item.imageId)), `Missing portfolio photo ${item.imageId}`).toBe(true);
      }
    }

    for (const p of SEED_FEED_POSTS) {
      if (p.areaId) {
        expect(areaById(p.areaId), `Invalid post area ${p.areaId} on ${p.id}`).toBeDefined();
      }
      if (p.imageId) {
        expect(fs.existsSync(path.join(publicDir, p.imageId)), `Missing feed image ${p.imageId} on ${p.id}`).toBe(true);
      }
    }
  });

  it("contains zero leaked phone numbers or contact-guard violations", () => {
    for (const a of SEED_ARTISANS) {
      expect(a.phone).toBe("");
      expect(containsContactInfo(a.businessName).blocked, `Artisan name blocked: ${a.businessName}`).toBe(false);
      expect(containsContactInfo(a.bio).blocked, `Artisan bio blocked: ${a.id}`).toBe(false);
    }
    for (const r of SEED_REVIEWS) {
      expect(containsContactInfo(r.text).blocked, `Review blocked: ${r.id}`).toBe(false);
    }
    for (const p of SEED_FEED_POSTS) {
      const postCheck = containsContactInfo(p.body);
      expect(postCheck.blocked, `Post ${p.id} blocked: ${postCheck.reason}`).toBe(false);
      for (const c of p.comments) {
        const cCheck = containsContactInfo(c.body);
        expect(cCheck.blocked, `Comment ${c.id} blocked: ${cCheck.reason}`).toBe(false);
      }
    }
  });
});
