import { Prisma } from "../../generated/prisma/client";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

/** Fixtures are process-local dates, so the profile timezone is the process one. */
export const PROCESS_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Generic in-memory Prisma fake shared by the card statement integration tests: real
 * generation math, real payment application and real services run over it. Relations
 * resolve through RELATIONS, `$transaction` rolls back on error, row locks are no-ops.
 */
export type Model =
	| "account"
	| "creditCard"
	| "cardStatement"
	| "transaction"
	| "installmentPlan"
	| "statementReconciliation"
	| "creditLimitChange"
	| "profile";
export type Row = Record<string, unknown> & { id: string };
export type Obj = Record<string, unknown>;

const RELATIONS: Partial<Record<Model, Record<string, [Model, string]>>> = {
	transaction: {
		billedPlan: ["installmentPlan", "installmentPlanId"],
		// Ownership filters of TransactionsService.findOne
		account: ["account", "accountId"],
		destinationAccount: ["account", "destinationAccountId"],
	},
	installmentPlan: { transaction: ["transaction", "transactionId"] },
	cardStatement: { creditCard: ["creditCard", "creditCardId"] },
	creditCard: { account: ["account", "accountId"] },
};

/** One-to-many relations: [child model, foreign key on the child]. */
const HAS_MANY: Partial<Record<Model, Record<string, [Model, string]>>> = {
	creditCard: { creditLimitChanges: ["creditLimitChange", "creditCardId"] },
};

const isObj = (v: unknown): v is Obj =>
	typeof v === "object" &&
	v !== null &&
	!(v instanceof Date) &&
	!Decimal.isDecimal(v) &&
	!Array.isArray(v);
const cmp = (v: unknown): unknown =>
	v instanceof Date ? v.getTime() : Decimal.isDecimal(v) ? new Decimal(v).toNumber() : v;

function matchValue(actual: unknown, cond: unknown): boolean {
	if (!isObj(cond)) return cmp(actual) === cmp(cond);
	const a = cmp(actual) as number;
	return Object.entries(cond).every(([op, v]) => {
		const b = cmp(v) as number;
		if (op === "in") return (v as unknown[]).map(cmp).includes(a);
		if (op === "not") return a !== b;
		if (op === "gt") return a > b;
		if (op === "gte") return a >= b;
		if (op === "lt") return a < b;
		if (op === "lte") return a <= b;
		throw new Error(`unsupported operator ${op}`);
	});
}

export class FakeDb {
	tables: Record<Model, Row[]> = {
		account: [],
		creditCard: [],
		cardStatement: [],
		transaction: [],
		installmentPlan: [],
		statementReconciliation: [],
		creditLimitChange: [],
		profile: [],
	};
	private seq = 0;

	private related(model: Model, key: string, row: Row): [Model, Row | undefined] | null {
		const rel = RELATIONS[model]?.[key];
		return rel ? [rel[0], this.tables[rel[0]].find((r) => r.id === row[rel[1]])] : null;
	}

	private matches(model: Model, row: Row, where: Obj): boolean {
		return Object.entries(where).every(([key, cond]) => {
			if (key === "OR") return (cond as Obj[]).some((c) => this.matches(model, row, c));
			const rel = isObj(cond) ? this.related(model, key, row) : null;
			if (rel) return rel[1] !== undefined && this.matches(rel[0], rel[1], cond as Obj);
			return matchValue(row[key], cond);
		});
	}

	private attach(model: Model, row: Row, include?: Obj): Row {
		const out: Row = { ...row };
		for (const [key, spec] of Object.entries(include ?? {})) {
			const many = HAS_MANY[model]?.[key];
			if (many) {
				const [child, foreignKey] = many;
				const orderBy = isObj(spec) ? (spec.orderBy as Obj | Obj[] | undefined) : undefined;
				out[key] = this.find(child, { where: { [foreignKey]: row.id }, orderBy });
				continue;
			}
			const rel = this.related(model, key, row);
			const nested = isObj(spec) && isObj(spec.include) ? spec.include : undefined;
			out[key] = rel?.[1] ? this.attach(rel[0], rel[1], nested) : null;
		}
		return out;
	}

	private find(model: Model, args: { where?: Obj; orderBy?: Obj | Obj[]; include?: Obj } = {}) {
		const rows = this.tables[model].filter((r) => this.matches(model, r, args.where ?? {}));
		const order = [args.orderBy ?? []].flat();
		rows.sort((x, y) => {
			for (const o of order) {
				const [key, dir] = Object.entries(o)[0];
				const d = (cmp(x[key]) as number) - (cmp(y[key]) as number);
				if (d) return dir === "desc" ? -d : d;
			}
			return 0;
		});
		return rows.map((r) => this.attach(model, r, args.include));
	}

	private write(row: Row, data: Obj): void {
		for (const [key, v] of Object.entries(data)) {
			row[key] =
				isObj(v) && "increment" in v
					? new Decimal(row[key] as Decimal).add(v.increment as number)
					: isObj(v) && "decrement" in v
						? new Decimal(row[key] as Decimal).sub(v.decrement as number)
						: v;
		}
	}

	insert(model: Model, data: Obj): Row {
		this.seq += 1;
		const defaults: Obj =
			model === "transaction"
				? {
						destinationAccountId: null,
						statementId: null,
						commissionType: null,
						installmentPlanId: null,
						installmentNumber: null,
						appliedStatementId: null,
						appliedCommissions: 0,
						appliedInterest: 0,
						appliedPrincipal: 0,
						appliedInstallments: 0,
					}
				: model === "cardStatement"
					? { paidAmount: 0, isPaid: false, isActive: true, remainingBalance: null }
					: model === "installmentPlan"
						? { importedMonths: 0 }
						: model === "statementReconciliation"
							? { adoptedAt: null }
							: {};
		const row: Row = {
			id: `${model}-${this.seq}`,
			createdAt: new Date(this.seq),
			...defaults,
			...data,
		};
		this.tables[model].push(row);
		return row;
	}

	private delegate(model: Model) {
		const byId = (where: Obj) => {
			const row = this.tables[model].find((r) => r.id === where.id);
			if (!row) throw new Error(`${model} ${String(where.id)} not found`);
			return row;
		};
		return {
			findMany: async (args?: { where?: Obj; orderBy?: Obj | Obj[]; include?: Obj }) =>
				this.find(model, args),
			findFirst: async (args?: { where?: Obj; orderBy?: Obj | Obj[]; include?: Obj }) =>
				this.find(model, args)[0] ?? null,
			findUniqueOrThrow: async ({ where }: { where: Obj }) => ({ ...byId(where) }),
			findUnique: async ({ where }: { where: Obj }) =>
				this.find(model, {
					where: isObj(where.creditCardId_periodStart) ? where.creditCardId_periodStart : where,
				})[0] ?? null,
			create: async ({ data }: { data: Obj }) => ({ ...this.insert(model, data) }),
			update: async ({ where, data }: { where: Obj; data: Obj }) => {
				const row = byId(where);
				this.write(row, data);
				return { ...row };
			},
			updateMany: async ({ where, data }: { where: Obj; data: Obj }) => {
				const rows = this.tables[model].filter((r) => this.matches(model, r, where));
				for (const row of rows) this.write(row, data);
				return { count: rows.length };
			},
			delete: async ({ where }: { where: Obj }) => {
				const row = byId(where);
				this.tables[model] = this.tables[model].filter((r) => r !== row);
				return row;
			},
			deleteMany: async ({ where }: { where: Obj }) => {
				const kept = this.tables[model].filter((r) => !this.matches(model, r, where));
				const count = this.tables[model].length - kept.length;
				this.tables[model] = kept;
				return { count };
			},
			aggregate: async ({ where, _sum }: { where: Obj; _sum: Obj }) => {
				const rows = this.find(model, { where });
				const sums: Obj = {};
				for (const key of Object.keys(_sum)) {
					sums[key] = rows.reduce((s, r) => s.add(r[key] as Decimal), new Decimal(0));
				}
				return { _sum: sums };
			},
		};
	}

	client(): Obj {
		const models = Object.keys(this.tables) as Model[];
		const client: Obj = Object.fromEntries(models.map((m) => [m, this.delegate(m)]));
		client.$queryRaw = async () => []; // row locks are a no-op in memory
		client.$transaction = async (cb: (tx: unknown) => Promise<unknown>) => {
			const snapshot = Object.fromEntries(
				models.map((m) => [m, this.tables[m].map((r) => ({ ...r }))]),
			);
			try {
				return await cb(client);
			} catch (error) {
				this.tables = snapshot as Record<Model, Row[]>;
				throw error;
			}
		};
		return client;
	}

	expense(accountId: string, amount: number, date: Date): Row {
		this.addBalance(accountId, amount);
		return this.insert("transaction", {
			accountId,
			type: "EXPENSE",
			amount: new Decimal(amount),
			date,
		});
	}

	payment(accountId: string, amount: number, date: Date): Row {
		this.addBalance(accountId, -amount);
		return this.insert("transaction", {
			accountId: "acc-debit",
			destinationAccountId: accountId,
			type: "PAYMENT",
			amount: new Decimal(amount),
			date,
		});
	}

	addBalance(accountId: string, delta: Decimal | number): void {
		const account = this.tables.account.find((a) => a.id === accountId);
		if (account) account.balance = new Decimal(account.balance as Decimal).add(delta);
	}

	balance(accountId: string): string {
		return new Decimal(
			this.tables.account.find((a) => a.id === accountId)?.balance as Decimal,
		).toFixed(2);
	}
}

export function seedCard(db: FakeDb, id: string): { id: string; accountId: string } {
	const accountId = `acc-${id}`;
	db.tables.account.push({
		id: accountId,
		profileId: "profile-1",
		profile: { timezone: PROCESS_TZ },
		type: "CREDIT",
		balance: new Decimal(0),
	});
	db.tables.creditCard.push({
		id,
		accountId,
		cutDay: 15,
		interestRate: new Decimal("0.36"),
		creditLimit: new Decimal(20000),
		paymentDueDays: 20,
		createdAt: new Date(2026, 0, 1),
		isActive: true,
	});
	return { id, accountId };
}
