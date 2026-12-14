import { Decimal, money, sumMoney } from './money';

/**
 * Contract-side figures: quotation and contract value, revised value after
 * variations, remaining balance and amount currently due. These are not ledger
 * balances; they are computed from the contract, its variations, payment
 * stages and posted receipts. The API, web and mobile all use these functions.
 */

export type ContractType = 'without_material' | 'with_material' | 'fixed' | 'custom';

/** Per-square-foot contracts derive their base from area x rate; fixed and custom take it as entered. */
export function isAreaRate(type: ContractType): boolean {
  return type === 'without_material' || type === 'with_material';
}

export interface ServiceLineInput {
  calcType: 'fixed' | 'qty_rate';
  qty?: Decimal.Value | null;
  rate?: Decimal.Value | null;
  amount?: Decimal.Value | null;
}

export interface FloorLineInput {
  area: Decimal.Value;
  /** Defaults to the contract rate. */
  rate?: Decimal.Value | null;
}

export interface ValueInput {
  contractType: ContractType;
  coveredArea?: Decimal.Value | null;
  rate?: Decimal.Value | null;
  /** Fixed and custom contracts only. */
  baseValue?: Decimal.Value | null;
  floors?: FloorLineInput[];
  services?: ServiceLineInput[];
  discount?: Decimal.Value | null;
}

export interface ValueResult {
  coveredArea: Decimal | null;
  base: Decimal;
  floors: Decimal[];
  services: Decimal[];
  extras: Decimal;
  discount: Decimal;
  total: Decimal;
}

export class ContractValueError extends Error {
  constructor(
    message: string,
    public readonly field: string,
  ) {
    super(message);
    this.name = 'ContractValueError';
  }
}

const present = (v: Decimal.Value | null | undefined): v is Decimal.Value => v !== null && v !== undefined && v !== '';

export function serviceAmount(line: ServiceLineInput): Decimal {
  if (line.calcType === 'qty_rate') {
    if (!present(line.qty) || !present(line.rate)) throw new ContractValueError('Enter quantity and rate', 'services');
    return money(new Decimal(line.qty).times(line.rate));
  }
  if (!present(line.amount)) throw new ContractValueError('Enter the amount', 'services');
  return money(line.amount);
}

/**
 * Value of a quotation or contract.
 * Example from the requirements: 2,000 sq. ft. x Rs. 600 + Rs. 200,000 services = Rs. 1,400,000.
 */
export function computeValue(input: ValueInput): ValueResult {
  let base: Decimal;
  let coveredArea: Decimal | null = present(input.coveredArea) ? new Decimal(input.coveredArea) : null;
  let floors: Decimal[] = [];
  if (isAreaRate(input.contractType)) {
    if (input.floors?.length) {
      floors = input.floors.map((f) => {
        const rate = present(f.rate) ? f.rate : input.rate;
        if (!present(rate)) throw new ContractValueError('Enter the rate', 'rate');
        return money(new Decimal(f.area).times(rate));
      });
      coveredArea = input.floors.reduce((a, f) => a.plus(f.area), new Decimal(0));
      base = sumMoney(floors);
    } else {
      if (!coveredArea || coveredArea.lte(0)) throw new ContractValueError('Enter the covered area', 'coveredArea');
      if (!present(input.rate) || new Decimal(input.rate).lte(0)) throw new ContractValueError('Enter the rate per sq. ft.', 'rate');
      base = money(coveredArea.times(input.rate));
    }
  } else if (input.contractType === 'custom' && !present(input.baseValue) && (input.services?.length ?? 0) > 0) {
    // Custom work priced entirely by its item lines (finishing, renovation).
    base = money(0);
  } else {
    if (!present(input.baseValue) || new Decimal(input.baseValue).lte(0)) {
      throw new ContractValueError('Enter the contract price', 'baseValue');
    }
    base = money(input.baseValue);
  }
  const services = (input.services ?? []).map(serviceAmount);
  const extras = sumMoney(services);
  const discount = money(present(input.discount) ? input.discount : 0);
  if (discount.isNegative()) throw new ContractValueError('Discount cannot be negative', 'discount');
  const total = base.plus(extras).minus(discount);
  if (total.lte(0)) throw new ContractValueError('The total must be greater than zero', 'discount');
  return { coveredArea, base, floors, services, extras, discount, total };
}

export interface VariationLike {
  kind: 'addition' | 'reduction';
  amount: Decimal.Value;
}

export function revisedValue(originalValue: Decimal.Value, variations: VariationLike[]): Decimal {
  const add = sumMoney(variations.filter((v) => v.kind === 'addition').map((v) => v.amount));
  const red = sumMoney(variations.filter((v) => v.kind === 'reduction').map((v) => v.amount));
  return money(new Decimal(originalValue).plus(add).minus(red));
}

export interface StageLike {
  id: string;
  amount: Decimal.Value;
  /** True once staff marked the stage due. */
  isDue: boolean;
}

export interface ReceiptLike {
  amount: Decimal.Value;
  allocations: { paymentStageId: string; amount: Decimal.Value }[];
}

export interface StageStatus {
  id: string;
  amount: Decimal;
  received: Decimal;
  outstanding: Decimal;
  isDue: boolean;
}

export interface ContractSummary {
  originalValue: Decimal;
  additions: Decimal;
  reductions: Decimal;
  revisedValue: Decimal;
  received: Decimal;
  /** Revised value minus net receipts. */
  remainingBalance: Decimal;
  scheduled: Decimal;
  /** Revised value minus the scheduled stages; non-zero means the schedule needs updating. */
  unscheduled: Decimal;
  /** Receipts not yet applied to a stage (customer advance). */
  unallocated: Decimal;
  /** Unpaid part of stages that have been marked due. A future instalment is not due. */
  amountDue: Decimal;
  stages: StageStatus[];
}

/**
 * Example from the requirements: a Rs. 5,000,000 contract with Rs. 1,250,000
 * received has a remaining balance of Rs. 3,750,000.
 */
export function contractSummary(input: {
  originalValue: Decimal.Value;
  variations: VariationLike[];
  stages: StageLike[];
  receipts: ReceiptLike[];
}): ContractSummary {
  const original = money(input.originalValue);
  const additions = sumMoney(input.variations.filter((v) => v.kind === 'addition').map((v) => v.amount));
  const reductions = sumMoney(input.variations.filter((v) => v.kind === 'reduction').map((v) => v.amount));
  const revised = original.plus(additions).minus(reductions);
  const received = sumMoney(input.receipts.map((r) => r.amount));
  const allocations = input.receipts.flatMap((r) => r.allocations);
  const allocated = sumMoney(allocations.map((a) => a.amount));
  const stages = input.stages.map((s) => {
    const amount = money(s.amount);
    const got = sumMoney(allocations.filter((a) => a.paymentStageId === s.id).map((a) => a.amount));
    const outstanding = Decimal.max(amount.minus(got), 0);
    return { id: s.id, amount, received: got, outstanding, isDue: s.isDue };
  });
  const scheduled = sumMoney(stages.map((s) => s.amount));
  const amountDue = sumMoney(stages.filter((s) => s.isDue).map((s) => s.outstanding));
  return {
    originalValue: original,
    additions,
    reductions,
    revisedValue: revised,
    received,
    remainingBalance: revised.minus(received),
    scheduled,
    unscheduled: revised.minus(scheduled),
    unallocated: received.minus(allocated),
    amountDue,
    stages,
  };
}

/** Stage amounts from percentages of a contract value; the last stage absorbs rounding. */
export function stageAmountsFromPercent(value: Decimal.Value, percents: Decimal.Value[]): Decimal[] {
  const total = money(value);
  const amounts = percents.map((p) => money(total.times(p).dividedBy(100)));
  const pctSum = percents.reduce<Decimal>((a, p) => a.plus(p), new Decimal(0));
  if (pctSum.equals(100) && amounts.length) {
    const diff = total.minus(sumMoney(amounts));
    amounts[amounts.length - 1] = amounts[amounts.length - 1]!.plus(diff);
  }
  return amounts;
}
