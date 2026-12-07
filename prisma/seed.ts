import { PrismaClient, Role, StaffType } from "@prisma/client";
import { randomBytes, randomUUID } from "crypto";
import bcrypt from "bcryptjs";
import {
  cleanDisplayName,
  DEFAULT_LEAD_SOURCES,
  DEFAULT_PACKAGES,
  DEFAULT_TEAM_ROLES,
  normalizeMasterName,
} from "../src/lib/master-data-normalize";
import {
  isPasswordLengthValid,
  MIN_PASSWORD_LENGTH,
} from "../src/lib/password-policy";

const prisma = new PrismaClient();

const SEED_USERS: Array<{ email: string; name: string; role: Role }> = [
  { email: "salman@cautools.com", name: "Salman", role: Role.ADMIN },
  { email: "juan@cautools.com", name: "Juan", role: Role.EDITOR },
  { email: "irfan@cautools.com", name: "Irfan", role: Role.VIEWER },
  { email: "aqza@cautools.com", name: "Aqza", role: Role.VIEWER },
];

export function assertSeedAllowed(
  env: Record<string, string | undefined> = process.env
): void {
  if (env.NODE_ENV === "production" && env.ALLOW_PRODUCTION_SEED !== "true") {
    throw new Error(
      "Refusing to run prisma/seed.ts when NODE_ENV=production unless ALLOW_PRODUCTION_SEED=true"
    );
  }
}

export function resolveSeedPassword(
  env: Record<string, string | undefined> = process.env
): string {
  const configured = env.SEED_DEFAULT_PASSWORD;
  if (configured && configured.length > 0) {
    if (!isPasswordLengthValid(configured)) {
      throw new Error(
        `SEED_DEFAULT_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`
      );
    }
    return configured;
  }
  return randomBytes(18).toString("base64url");
}

// Helper: random int dalam range
const rand = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

// Helper: random pick dari array
const pick = <T>(arr: T[]): T => {
  const item = arr[Math.floor(Math.random() * arr.length)];
  if (item === undefined) throw new Error("pick: array kosong");
  return item;
};

const SAMPLE_HASHTAGS = [
  ["#fyp", "#tongkrongan", "#pov"],
  ["#fyp", "#sundakeren", "#bandung"],
  ["#viral", "#pov", "#story"],
  ["#fyp", "#humor", "#meme"],
  ["#fyp", "#vlog", "#dailylife"],
  ["#fyp", "#tutorial", "#tips"],
  ["#fyp", "#review", "#kuliner"],
  ["#fyp", "#asmr"],
];

const SAMPLE_CAPTIONS = [
  "POV: lo ketemu temen lama di cafe",
  "Trik bikin kopi enak di rumah part 2",
  "Ini kenapa gen Z susah nabung 😭",
  "Reaction nonton video lama gue",
  "Storytime: kerja di startup tahun pertama",
  "Top 5 makanan murah di Bandung",
  "Day in my life sebagai software engineer",
  "Review honest gadget murah viral",
  "POV: lo telat meeting Senin pagi",
  "Hidup hemat anak kos part 7",
];

async function seedUsers() {
  const seedPassword = resolveSeedPassword();
  const passwordHash = await bcrypt.hash(seedPassword, 10);

  for (const u of SEED_USERS) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role },
      create: {
        email: u.email,
        name: u.name,
        role: u.role,
        passwordHash,
        mustChangePassword: true,
      },
    });

    // Pastikan setiap User memiliki tepat satu Staff (relasi 1:1) tanpa bentrok normalizedName
    const displayName = cleanDisplayName(user.name);
    const normalizedName = normalizeMasterName(displayName);
    const existingByUser = await prisma.staff.findUnique({ where: { userId: user.id } });
    if (existingByUser) {
      await prisma.staff.update({
        where: { id: existingByUser.id },
        data: { name: displayName, normalizedName, email: user.email, type: StaffType.INTERNAL },
      });
    } else {
      const existingByName = await prisma.staff.findUnique({ where: { normalizedName } });
      if (existingByName && existingByName.userId === null) {
        await prisma.staff.update({
          where: { id: existingByName.id },
          data: {
            name: displayName,
            email: user.email,
            type: StaffType.INTERNAL,
            userId: user.id,
          },
        });
      } else {
        await prisma.staff.create({
          data: {
            name: displayName,
            normalizedName: existingByName
              ? `${normalizedName} (${user.email.toLowerCase()})`
              : normalizedName,
            email: user.email,
            type: StaffType.INTERNAL,
            userId: user.id,
          },
        });
      }
    }
  }

  for (const name of DEFAULT_PACKAGES) {
    await prisma.package.upsert({
      where: { normalizedName: normalizeMasterName(name) },
      update: {},
      create: { name, normalizedName: normalizeMasterName(name) },
    });
  }

  for (const name of DEFAULT_LEAD_SOURCES) {
    await prisma.leadSource.upsert({
      where: { normalizedName: normalizeMasterName(name) },
      update: {},
      create: { name, normalizedName: normalizeMasterName(name) },
    });
  }

  for (const name of DEFAULT_TEAM_ROLES) {
    await prisma.teamRole.upsert({
      where: { normalizedName: normalizeMasterName(name) },
      update: {},
      create: { name, normalizedName: normalizeMasterName(name) },
    });
  }

  console.log(
    `✅ Upserted ${SEED_USERS.length} users + 1:1 Staff + default master data`
  );
}

async function main() {
  assertSeedAllowed();
  console.log("🌱 Seeding...");

  await seedUsers();

  // Clear existing video-related data (NOT users)
  await prisma.videoSnapshot.deleteMany();
  await prisma.recommendation.deleteMany();
  await prisma.scrapeJob.deleteMany();
  await prisma.video.deleteMany();

  const now = new Date();

  // Generate 25 dummy videos posted dalam 90 hari terakhir
  for (let i = 0; i < 25; i++) {
    const daysAgo = rand(1, 89);
    const postedAt = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);

    // Random posting hour, bias ke evening (engagement biasanya tinggi)
    postedAt.setHours(rand(0, 23), rand(0, 59), 0, 0);

    const duration = pick([8, 12, 15, 18, 25, 30, 45, 60, 75, 90]);
    const baseViews = rand(5000, 500000);

    const video = await prisma.video.create({
      data: {
        tiktokId: `dummy_${i}_${randomUUID().slice(0, 8)}`,
        caption: pick(SAMPLE_CAPTIONS),
        postedAt,
        durationSeconds: duration,
        thumbnailUrl: `https://picsum.photos/seed/${i}/400/600`,
        videoUrl: `https://tiktok.com/@abangabanganthis/video/dummy_${i}`,
        hashtags: pick(SAMPLE_HASHTAGS),
      },
    });

    // Generate 3 snapshots per video (kemarin, hari ini, atau seminggu lalu — variasi)
    const snapshotDays = [Math.min(daysAgo, 7), Math.min(daysAgo, 3), 0];

    for (const dayOffset of snapshotDays) {
      const capturedAt = new Date(now.getTime() - dayOffset * 24 * 60 * 60 * 1000);

      // Metrics tumbuh seiring waktu: snapshot lebih lama = views lebih kecil
      const growthFactor = 1 - dayOffset / 30;
      const views = Math.floor(baseViews * growthFactor);
      const likes = Math.floor(views * (rand(2, 15) / 100));
      const comments = Math.floor(views * (rand(0, 5) / 100));
      const shares = Math.floor(views * (rand(0, 3) / 100));
      const saves = Math.floor(views * (rand(0, 4) / 100));

      await prisma.videoSnapshot.create({
        data: {
          videoId: video.id,
          capturedAt,
          views: BigInt(views),
          likes: BigInt(likes),
          commentsCount: BigInt(comments),
          shares: BigInt(shares),
          saves: BigInt(saves),
        },
      });
    }
  }

  // Dummy scrape job log
  await prisma.scrapeJob.create({
    data: {
      status: "success",
      provider: "mock",
      videosFound: 25,
      videosNew: 25,
      snapshotsAdded: 75,
      finishedAt: new Date(),
      durationMs: 1234,
    },
  });

  const videoCount = await prisma.video.count();
  const snapshotCount = await prisma.videoSnapshot.count();
  console.log(`✅ Seeded ${videoCount} videos, ${snapshotCount} snapshots`);
}

const isDirectExecution =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv.some(
    (arg) => arg.endsWith("seed.ts") || arg.endsWith("seed.js")
  );

if (isDirectExecution) {
  main()
    .catch((e) => {
      console.error("❌ Seed failed:", e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
