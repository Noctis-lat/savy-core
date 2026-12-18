import { NestFactory } from "@nestjs/core";
import { StatementBackfillModule } from "../src/card-statements/statement-backfill.module";
import type {
	BackfillOptions,
	BackfillSummary,
} from "../src/card-statements/statement-backfill.service";
import { StatementBackfillService } from "../src/card-statements/statement-backfill.service";

const USAGE = `Recompute generated credit card statements with the current math.

Usage: bun run backfill:card-statements [--dry-run | --apply] [--profile <id>] [--card <id>]

  --dry-run         Compute and print the diff, then roll back (default)
  --apply           Persist the recomputed statements
  --profile <id>    Only cards of this profile
  --card <id>       Only this credit card`;

function parseArgs(argv: string[]): BackfillOptions | null {
	const options: BackfillOptions = { apply: false };
	let dryRun = false;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--help" || arg === "-h") return null;
		if (arg === "--apply") options.apply = true;
		else if (arg === "--dry-run") dryRun = true;
		else if (arg === "--profile" || arg === "--card") {
			const value = argv[++i];
			if (!value || value.startsWith("--")) throw new Error(`${arg} requires an id`);
			if (arg === "--profile") options.profileId = value;
			else options.cardId = value;
		} else throw new Error(`Unknown argument: ${arg}`);
	}
	if (dryRun && options.apply) throw new Error("--dry-run and --apply are exclusive");
	return options;
}

function printSummary(summary: BackfillSummary): void {
	for (const card of summary.cards) {
		console.log(
			`\nCard ${card.cardId}: ${card.statements} statements, ${card.changed.length} changed`,
		);
		for (const diff of card.changed) {
			console.log(`  Statement ${diff.statementId} (cut ${diff.periodEnd.toISOString()})`);
			for (const [field, change] of Object.entries(diff.changes)) {
				console.log(`    ${field}: ${change.old} -> ${change.new}`);
			}
		}
	}
	for (const failure of summary.failures) {
		console.log(`\nCard ${failure.cardId} FAILED: ${failure.error}`);
	}
	console.log(`\n${summary.applied ? "APPLIED" : "DRY RUN (nothing persisted)"}`);
	console.log(`Cards processed:     ${summary.cards.length}`);
	console.log(`Statements changed:  ${summary.statementsChanged}`);
	console.log(`Interest delta:      ${summary.interestDelta.toFixed(2)}`);
	console.log(`Failures:            ${summary.failures.length}`);
}

async function main(): Promise<void> {
	const options = parseArgs(process.argv.slice(2));
	if (!options) {
		console.log(USAGE);
		return;
	}
	console.warn(
		"WARNING: run with the API stopped or off-peak. Each card's account row is locked " +
			"(SELECT ... FOR UPDATE) until its transaction ends, dry runs included " +
			"(they hold the lock until the rollback).",
	);
	const app = await NestFactory.createApplicationContext(StatementBackfillModule, {
		logger: ["error", "warn", "log"],
	});
	try {
		const summary = await app.get(StatementBackfillService).run(options);
		printSummary(summary);
		process.exitCode = summary.failures.length > 0 ? 1 : 0;
	} finally {
		await app.close();
	}
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
});
