/**
 * Starter quotation setup every company receives the first time it opens
 * quotation templates (version 2: agreement format).
 *
 * The three agreement templates share one base: the same sections and terms,
 * with only the lines that differ between grey structure, red structure and
 * finishes. Wording follows the labour-rate agreement the company supplied.
 * Lines we could not take from that agreement (mostly the finishes scope) are
 * written as "[Edit: ...]" placeholders so nobody signs a guessed term.
 */

export type SectionStyle = 'paragraph' | 'numbered' | 'lettered' | 'bullets';

export interface StarterClause {
  key: string;
  section: string;
  title: string;
  body: string;
  level?: 1 | 2;
  style?: SectionStyle;
}

export interface StarterItem {
  key: string;
  name: string;
  kind: 'work' | 'material' | 'service';
  unit: string | null;
  calcType: 'fixed' | 'qty_rate';
  defaultRate: string | null;
  details: string | null;
  clauses?: string[];
}

export interface StarterTemplate {
  name: string;
  contractType: 'without_material' | 'with_material' | 'fixed' | 'custom';
  defaultRate: string | null;
  baseDescription: string;
  validityDays: number;
  paymentSchedule: { milestone: string; percent: string; days?: number | null }[];
  items: { key: string; qty?: string | null }[];
  clauses: string[];
  floors: string[];
  documentKind: 'quotation' | 'agreement';
  documentTitle: string;
  includedInRate: string;
  extraItems: string;
}

/** 2: agreement templates. 3: adds the short "included in the rate" and extra-item lists printed on quotations. */
export const STARTER_VERSION = 3;

/** Template names of the first starter pack; archived when a company moves to version 2. */
export const V1_TEMPLATE_NAMES = ['Grey structure (labour only)', 'Grey structure (with material)', 'Finishing work', 'Renovation'];

const S = {
  value: 'CONTRACT VALUE',
  notIncluded: 'a) WORK NOT INCLUDED',
  extra: 'b) ITEMS EXCLUDED FROM THE QUOTATION AND CHARGED EXTRA',
  sub: 'I. SUB STRUCTURE',
  sup: 'II. SUPER STRUCTURE (RED STRUCTURE)',
  grey: 'III. SCOPE OF WORK FOR GREY STRUCTURE',
  finish: 'IV. SCOPE OF WORK FOR FINISHES',
  client: 'CLIENT RESPONSIBILITIES',
  general: 'GENERAL TERMS & CONDITIONS',
  time: 'COMPLETION TIME',
  pay: 'SCHEDULE OF PAYMENTS',
  ep: 'ELECTRICAL AND PLUMBING WORK',
};

const VALUE_TAIL =
  'on the plot in accordance with the drawings and specifications provided by the client. The provided and expected approximate covered area, rates and cost of the project are as follows:\n{{value_table}}';
const NOT_INCLUDED_TAIL =
  'roof treatment, woodwork, doors, cupboards, windows, grills, false ceiling, paint and any other work not mentioned in the above rates. Construction will be done as per the approved drawings. Any change or extra work will be charged separately.';

export const STARTER_CLAUSES: StarterClause[] = [
  // 1. Contract value: one sentence per template.
  { key: 'value_grey', section: S.value, title: 'Grey structure', body: `This contract is based on a lump sum area of {{area}} at a labour rate of {{rate}} per SFT for civil works up to grey structure ${VALUE_TAIL}` },
  { key: 'value_red', section: S.value, title: 'Red structure', body: `This contract is based on a lump sum area of {{area}} at a labour rate of {{rate}} per SFT for civil works up to red structure ${VALUE_TAIL}` },
  { key: 'value_finish', section: S.value, title: 'Finishes', body: `This contract is based on a lump sum area of {{area}} at a labour rate of {{rate}} per SFT for civil works up to grey structure and all finishing works listed below ${VALUE_TAIL}` },

  // a) Work not included: red adds plaster and PCC.
  { key: 'excl_grey', section: S.notIncluded, title: 'Grey structure', level: 2, body: `Work not included: excavation, backfill, compaction, electrical and plumbing, ${NOT_INCLUDED_TAIL}` },
  { key: 'excl_red', section: S.notIncluded, title: 'Red structure', level: 2, body: `Work not included: excavation, backfill, compaction, electrical and plumbing, plaster, PCC (kacha floor), side passage and ramp, ${NOT_INCLUDED_TAIL}` },
  { key: 'excl_finish', section: S.notIncluded, title: 'Finishes', level: 2, body: 'Work not included: excavation, backfill and compaction, and [Edit: list any other work that is not included]. Construction will be done as per the approved drawings. Any change or extra work will be charged separately.' },

  // b) Extra-rate items.
  {
    key: 'extra_items',
    section: S.extra,
    title: 'Structure',
    level: 2,
    style: 'bullets',
    body: 'Any kind of work outside the boundary wall, except the ramp, charged extra by mutual understanding\nWaterproofing (top roof)\nFlooring works (marble / tile)\nThermopore sheets on the roof top\nR.C.C wall @ Rs. 250 / SFT\nR.C.C parapet wall @ Rs. 250 / SFT\nStore room (lump sum) Rs. 25,000',
  },
  {
    key: 'extra_finish',
    section: S.extra,
    title: 'Finishes',
    level: 2,
    style: 'bullets',
    body: 'Any kind of work outside the boundary wall, except the ramp, charged extra by mutual understanding\nR.C.C wall @ Rs. 250 / SFT\nR.C.C parapet wall @ Rs. 250 / SFT\nStore room (lump sum) Rs. 25,000\n[Edit: add any other extra-rate items]',
  },

  // I-III: structure scope, shared.
  {
    key: 'scope_sub',
    section: S.sub,
    title: 'Sub structure',
    level: 2,
    style: 'numbered',
    body: "According to the structural engineer's design.\nFoundation preparation according to the drawings.\nLean concrete as per the drawings.\nStrip footing as per the structural design.\nBrick masonry work up to plinth beam in cement sand mortar (1:5).\nUnderground water tank and septic tank, complete, as per the drawings.\nPlinth beam and DPC as per the drawings.",
  },
  {
    key: 'scope_sup',
    section: S.sup,
    title: 'Super structure',
    level: 2,
    style: 'numbered',
    body: "According to the structural engineer's design.\nBrick masonry 4½\" or 9\" thick up to ceiling level where required.\nDoor chokhats.\nBand beam at lintel level.\nRoof structure: RCC slabs, lintels and beams as per the drawings.\nBrick masonry parapet wall. An R.C.C parapet wall is charged extra @ Rs. 250 / SFT.\nFormwork will be plywood.\nOverhead water tank, complete, as per the drawings.\nMumty room as per the drawings.\nBoundary wall as per the drawings.",
  },
  {
    key: 'scope_grey',
    section: S.grey,
    title: 'Grey structure',
    level: 2,
    style: 'numbered',
    body: 'Dareshi and compaction of backfill material by manual / jumper (paid by the owner).\nFloor (kacha, PCC 1:4:8).\nSide passage and ramp kacha.\nAll kinds of internal and external plaster work (simple plaster, no design inside or outside the building).',
  },
  {
    key: 'scope_finish',
    section: S.finish,
    title: 'Finishes',
    level: 2,
    style: 'numbered',
    body: 'Flooring: [Edit: tile / marble, areas and skirting].\nWaterproofing and roof treatment: [Edit: details].\nPaint and putty: [Edit: internal and external, number of coats].\nElectrical and plumbing: [Edit: labour only or with fittings].\nWoodwork, doors and windows: [Edit: items].\nFalse ceiling: [Edit: areas and type].\n[Edit: add or remove finishing items to match the scope agreed with the client].',
  },

  // 2. Client responsibilities, shared.
  {
    key: 'client',
    section: S.client,
    title: 'Client responsibilities',
    style: 'numbered',
    body: 'The owner shall provide the contractor clean possession of the land for construction of the house.\nProvision of all working drawings.\nProvision of water and electricity.\nExcavation and compaction charges will be paid by the client as per site.\nWatchman.\nAll kinds of curing (tarai) work.\nProvision of all construction material.\nPermits are the responsibility of the client.',
  },

  // 3. General terms, shared.
  {
    key: 'general',
    section: S.general,
    title: 'General terms',
    style: 'lettered',
    body: 'The contractor shall submit a bill for all work executed, and payment will be released after joint verification but not later than two (2) days. Slab pouring payments are released one day before slab pouring or on the day of slab pouring.\nAll payments shall be made to the contractor according to the payment schedule attached with this agreement.\n{{company}} carries out the works discussed in the quotation. Any item added or excluded is charged at the unit rates. Any work that is not discussed and has no unit rate will be charged at market rates agreed by both parties (client and contractor).\nAll changes in the work shall be authorized by a written change order signed by the owner.\nThe rates for construction of the project are agreed on the basis of an approximate area of {{area}}, covering the floors listed above, open area, and the boundary wall inside the street.\nAll works shall be strictly carried out according to the drawings and specifications provided and duly approved by the owner.\nAny delay in the payment schedule by the owner shall be added to the completion period. Any delay in payment which results in idle labour will be charged to the owner at the terms agreed between both parties.\nContingency cost will be applied on the total estimate, if required, as decided at the time of agreement.\nThese prices are only for construction works. Fees or costs of approvals and any other special services are not included.\nAll dues of the society and electricity bills will be the responsibility of the employer.',
  },

  // 4. Completion time: differs by template.
  { key: 'time_grey', section: S.time, title: 'Grey structure', body: 'Completion time is 120 days excluding public holidays (Eid etc.) and weather delays. These delays will be notified to the owner of the plot. Work will be deemed completed when the plaster work (the last job of civil work) is completed.' },
  { key: 'time_red', section: S.time, title: 'Red structure', body: 'Completion time is 90 days excluding public holidays (Eid etc.) and weather delays. These delays will be notified to the owner of the plot. Work will be deemed completed when the red structure work is completed.' },
  { key: 'time_finish', section: S.time, title: 'Finishes', body: 'Completion time is [Edit: number of] days excluding public holidays (Eid etc.) and weather delays. These delays will be notified to the owner of the plot. Work will be deemed completed when [Edit: the last finishing item] is completed.' },

  // 5. Payment schedule, shared.
  {
    key: 'pay',
    section: S.pay,
    title: 'Payment schedule',
    body: 'The employer shall pay the contractor as per the following payment schedule against the estimated project cost of {{base_value}}.\n{{payment_schedule}}\nThe bank details for transactions related to this project are as follows:\n{{bank_details}}',
  },

  // Linked to catalog items, used when those items are added.
  {
    key: 'ep_scope',
    section: S.ep,
    title: 'Electrical and plumbing labour',
    style: 'numbered',
    body: "All electrical and plumbing labour from start to final completion is included for a separate lump sum. The client supplies all electrical and plumbing material, fittings and accessories.\nElectrical, grey stage: conduits, back boxes and DB boxes in walls and slabs as per electrical drawings.\nPlumbing, grey stage: water supply, drainage and sewerage pipes, connections to the tanks and septic tank, pressure testing before plaster.\nElectrical, final stage: wiring, distribution boards, switches, sockets, light fittings, fans, testing and commissioning.\nPlumbing, final stage: taps, mixers, showers, washbasins, WCs, sinks, geysers, pumps and accessories, testing for leaks.",
  },
  { key: 'ep_payment', section: S.ep, title: 'Electrical and plumbing payments', style: 'numbered', body: 'The electrical and plumbing lump sum is paid separately: 40% when grey-stage work starts, 30% when grey-stage work is complete before plaster, and 30% when final fixing of all accessories is complete and tested.' },
  { key: 'general_delay', section: S.general, title: 'Idle labour', style: 'lettered', body: 'If a payment is delayed more than 7 days, the contractor may stop work until paid, and idle labour is charged at the quoted rate.' },
];

export const STARTER_ITEMS: StarterItem[] = [
  { key: 'ep', name: 'Electrical and plumbing work (labour, lump sum)', kind: 'service', unit: 'Lump sum', calcType: 'fixed', defaultRate: '400000.00', details: 'All electrical and plumbing labour, grey stage and final fixing, testing and commissioning. Material, fittings and accessories by the client.', clauses: ['ep_scope', 'ep_payment'] },
  { key: 'mumty', name: 'Mumty shades', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'Jointly measured on completion and charged at the contract rate per SFT.' },
  { key: 'back_rcc', name: 'Back RCC wall', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: '250.00', details: 'RCC back wall, labour only, as per structural drawings.' },
  { key: 'rcc_parapet', name: 'RCC parapet wall', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: '250.00', details: 'RCC parapet wall, labour only. Brick parapet is included in the main rate.' },
  { key: 'store', name: 'Store room / servant quarter', kind: 'work', unit: 'Lump sum', calcType: 'fixed', defaultRate: '25000.00', details: 'Construction of store room or servant quarter, labour only.' },
  { key: 'side_wall', name: 'Side boundary wall', kind: 'work', unit: 'RFT', calcType: 'qty_rate', defaultRate: null, details: 'Side boundary wall, if required, labour only.' },
  { key: 'idle', name: 'Idle labour due to client delay', kind: 'service', unit: 'Per team per day', calcType: 'qty_rate', defaultRate: '5000.00', details: 'One team = 1 mason + 1 labourer.', clauses: ['general_delay'] },
  { key: 'excavation', name: 'Excavation, backfilling and compaction', kind: 'work', unit: 'Lump sum', calcType: 'fixed', defaultRate: null, details: 'Excavation for foundations, backfilling, dareshi and compaction.' },
  { key: 'waterproof', name: 'Waterproofing and roof treatment', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'Roof waterproofing and treatment including thermopore sheets where specified.' },
  { key: 'tile', name: 'Tile / marble flooring with skirting', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'Laying of tiles or marble with skirting, as per the client\'s selection.' },
  { key: 'paint', name: 'Paint and putty', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'Surface preparation, putty and paint, number of coats as agreed.' },
  { key: 'ceiling', name: 'False ceiling', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'False ceiling as per the approved design.' },
  { key: 'woodwork', name: 'Doors, windows and woodwork', kind: 'work', unit: 'Lump sum', calcType: 'fixed', defaultRate: null, details: 'Doors, windows, cupboards and woodwork as per the agreed schedule.' },
  { key: 'cement', name: 'Cement', kind: 'material', unit: 'Bag', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'steel', name: 'Steel / Saria', kind: 'material', unit: 'Tonne', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'bricks', name: 'Bricks', kind: 'material', unit: 'Per 1,000', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'sand', name: 'Sand / Rait', kind: 'material', unit: 'CFT', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'crush', name: 'Crush / Bajri', kind: 'material', unit: 'CFT', calcType: 'qty_rate', defaultRate: null, details: null },
];


/** The six milestones of the supplied agreement, as shares of its Rs. 875,000 value, with its day estimates. */
const STRUCTURE_SCHEDULE = [
  { milestone: 'Advance payment (upon signature of contract)', percent: '17.14', days: 0 },
  { milestone: 'Upon completion of plinth beam or DPC', percent: '11.43', days: 15 },
  { milestone: 'Upon completion of casting of 1st roof slab', percent: '22.86', days: 25 },
  { milestone: 'Upon completion of brick work up to door beam level of first floor', percent: '17.14', days: 20 },
  { milestone: 'Upon completion of casting of 2nd roof slab', percent: '22.86', days: 15 },
  { milestone: 'Upon completion of casting of mumty roof slab', percent: '8.57', days: 15 },
];

const FINISH_SCHEDULE = [
  { milestone: 'Advance payment (upon signature of contract)', percent: '10', days: 0 },
  { milestone: 'Upon completion of plinth beam or DPC', percent: '10', days: 15 },
  { milestone: 'Upon completion of casting of 1st roof slab', percent: '15', days: 25 },
  { milestone: 'Upon completion of brick work up to door beam level of first floor', percent: '10', days: 20 },
  { milestone: 'Upon completion of casting of 2nd roof slab', percent: '15', days: 15 },
  { milestone: 'Upon completion of casting of mumty roof slab', percent: '10', days: 15 },
  { milestone: 'Upon completion of plaster work', percent: '10', days: null },
  { milestone: '[Edit: finishing milestone]', percent: '10', days: null },
  { milestone: 'Upon completion and handover', percent: '10', days: null },
];

const FLOORS = ['Ground Floor', 'First Floor', 'Mumty'];

/** Short "included in the rate" lists, taken from the agreement's scope; printed on quotations. */
const RED_INCLUDED = [
  "Labour for foundation, plinth beam and DPC as per the structural engineer's design",
  'RCC columns, beams, lintels, band beams and roof slabs as per drawings',
  'Brick masonry up to ceiling level and brick parapet wall',
  'Underground water tank, septic tank and overhead water tank',
  'Mumty room and boundary wall as per drawings',
  'Plywood formwork (shuttering)',
];
const GREY_INCLUDED = [...RED_INCLUDED, 'All internal and external plaster (simple, no design)', 'Kacha floor (PCC 1:4:8), side passage and ramp'];
const FINISH_INCLUDED = [...GREY_INCLUDED, '[Edit: finishing works included in the rate]'];
/** Extra-rate items from the agreement, as "Item | Unit | Rate". */
const EXTRA_ITEMS = ['R.C.C wall | SFT | 250', 'R.C.C parapet wall | SFT | 250', 'Store room | Lump sum | 25000'].join('\n');
const TITLE = 'AGREEMENT FOR CONSTRUCTION OF HOUSE ON LABOUR RATE FOR RESIDENCE {{customer}}';
const SHARED_SCOPE = ['scope_sub', 'scope_sup'];
const CLOSING = ['client', 'general'];

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    name: 'Grey structure (labour rate)',
    contractType: 'without_material',
    defaultRate: '520.00',
    baseDescription: 'Civil works up to grey structure, labour rate. All construction material by the client.',
    validityDays: 30,
    paymentSchedule: STRUCTURE_SCHEDULE,
    items: [],
    clauses: ['value_grey', 'excl_grey', 'extra_items', ...SHARED_SCOPE, 'scope_grey', ...CLOSING, 'time_grey', 'pay'],
    floors: FLOORS,
    documentKind: 'agreement',
    documentTitle: TITLE,
    includedInRate: GREY_INCLUDED.join('\n'),
    extraItems: EXTRA_ITEMS,
  },
  {
    name: 'Red structure (labour rate)',
    contractType: 'without_material',
    defaultRate: null,
    baseDescription: 'Civil works up to red structure, labour rate. Plaster and PCC are not included. All construction material by the client.',
    validityDays: 30,
    paymentSchedule: STRUCTURE_SCHEDULE,
    items: [],
    clauses: ['value_red', 'excl_red', 'extra_items', ...SHARED_SCOPE, ...CLOSING, 'time_red', 'pay'],
    floors: FLOORS,
    documentKind: 'agreement',
    documentTitle: TITLE,
    includedInRate: RED_INCLUDED.join('\n'),
    extraItems: EXTRA_ITEMS,
  },
  {
    name: 'Finishes (labour rate, everything included)',
    contractType: 'without_material',
    defaultRate: null,
    baseDescription: 'Civil works up to grey structure and all finishing works, labour rate.',
    validityDays: 30,
    paymentSchedule: FINISH_SCHEDULE,
    items: [],
    clauses: ['value_finish', 'excl_finish', 'extra_finish', ...SHARED_SCOPE, 'scope_grey', 'scope_finish', ...CLOSING, 'time_finish', 'pay'],
    floors: FLOORS,
    documentKind: 'agreement',
    documentTitle: `${TITLE} (WITH FINISHES)`,
    includedInRate: FINISH_INCLUDED.join('\n'),
    extraItems: EXTRA_ITEMS,
  },
];
