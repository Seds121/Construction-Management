import type { ContractType, ServiceLineInput } from '@seds/contracts';
import { computeValue, ContractValueError, type ValueInput, type ValueResult } from '@seds/domain';
import { AppError } from '../common/errors';

/** computeValue with domain errors turned into 400 field errors. */
export function value(input: ValueInput): ValueResult {
  try {
    return computeValue(input);
  } catch (e) {
    if (e instanceof ContractValueError) throw new AppError(400, 'validation_failed', e.message, { [e.field]: [e.message] });
    throw e;
  }
}

export function serviceRows(services: ServiceLineInput[], amounts: { toFixed(n: number): string }[]) {
  return services.map((l, i) => ({
    description: l.description,
    calcType: l.calcType,
    qty: l.calcType === 'qty_rate' ? (l.qty ?? null) : null,
    rate: l.calcType === 'qty_rate' ? (l.rate ?? null) : null,
    amount: amounts[i]!.toFixed(2),
    sort: i,
  }));
}

export const isAreaType = (t: ContractType) => t === 'without_material' || t === 'with_material';

/** Quotation lines also keep the unit and full work description. */
export function quotationRows(services: ServiceLineInput[], amounts: { toFixed(n: number): string }[]) {
  return serviceRows(services, amounts).map((r, i) => ({ ...r, unit: services[i]!.unit ?? null, details: services[i]!.details ?? null }));
}
