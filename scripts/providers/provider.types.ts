import { z } from "zod";

export const ProviderNameSchema = z.enum([
  "wikidata",
  "fotmob",
  "transfermarkt",
  "api_football"
]);

export type ProviderName = z.infer<typeof ProviderNameSchema>;

const SOURCE_PRIORITY: Record<ProviderName, number> = {
  wikidata: 10,
  fotmob: 15,
  transfermarkt: 20,
  api_football: 30
};

export function canOverwriteStats(
  existingSource: string | null | undefined,
  incomingSource: ProviderName
): boolean {
  if (!existingSource) return true;
  const parsedExisting = ProviderNameSchema.safeParse(existingSource);
  if (!parsedExisting.success) return true;
  return SOURCE_PRIORITY[incomingSource] >= SOURCE_PRIORITY[parsedExisting.data];
}

const HttpsUrlSchema = z
  .string()
  .url()
  .refine((value) => value.startsWith("https://"), {
    message: "External media URL must use https:"
  });

export const ProviderClubRecordSchema = z.object({
  externalId: z.string().min(1),
  name: z.string().min(1),
  competitionId: z.string().nullable()
});

export type ProviderClubRecord = z.infer<typeof ProviderClubRecordSchema>;

export const ProviderStintRecordSchema = z.object({
  clubExternalId: z.string().min(1),
  clubName: z.string().min(1),
  isCurrent: z.boolean(),
  goals: z.number().int().nonnegative(),
  assists: z.number().int().nonnegative(),
  appearances: z.number().int().nonnegative(),
  firstDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  lastDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()
});

export type ProviderStintRecord = z.infer<typeof ProviderStintRecordSchema>;

export const ProviderPlayerRecordSchema = z.object({
  provider: ProviderNameSchema,
  externalId: z.string().min(1),
  name: z.string().min(1),
  knownName: z.string().min(1),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  nationality: z.string().min(1),
  heightCm: z.number().int().min(150).max(220).nullable(),
  position: z.string().min(1),
  subPosition: z.string().nullable(),
  currentClubExternalId: z.string().nullable(),
  currentClubName: z.string().nullable(),
  domesticCompetitionId: z.string().nullable(),
  photoUrl: HttpsUrlSchema.nullable(),
  marketValueEur: z.number().int().nonnegative().nullable(),
  peakMarketValueEur: z.number().int().nonnegative().nullable(),
  lastSeason: z.number().int().nonnegative().nullable(),
  careerGoals: z.number().int().nonnegative(),
  careerAssists: z.number().int().nonnegative(),
  careerAppearances: z.number().int().nonnegative(),
  bigFiveAppearances: z.number().int().nonnegative(),
  stints: z.array(ProviderStintRecordSchema)
});

export type ProviderPlayerRecord = z.infer<typeof ProviderPlayerRecordSchema>;
