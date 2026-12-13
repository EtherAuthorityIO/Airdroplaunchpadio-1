import assert from "node:assert/strict";
import { test } from "node:test";
import { db, officialCampaignSettings } from "@workspace/db";
import { initializeOfficialCampaignSettings } from "../src/routes/project-desk/official-campaign";

test("campaign settings initialization inserts only empty defaults and ignores an existing row", async () => {
  let insertedTable: unknown;
  let insertedValues: unknown;
  let conflictIgnored = false;
  const database = {
    insert(table: unknown) {
      insertedTable = table;
      return {
        values(values: unknown) {
          insertedValues = values;
          return {
            async onConflictDoNothing() {
              conflictIgnored = true;
              return [];
            },
          };
        },
      };
    },
  } as unknown as Pick<typeof db, "insert">;

  await initializeOfficialCampaignSettings(database);

  assert.equal(insertedTable, officialCampaignSettings);
  assert.deepEqual(insertedValues, {
    id: "primary",
    campaignId: null,
    website: "",
    socialLinks: [],
    updatedBy: null,
  });
  assert.equal(conflictIgnored, true);
});
