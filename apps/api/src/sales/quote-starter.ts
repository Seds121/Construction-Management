/**
 * Starter quotation setup every company receives the first time it opens
 * quotation templates. Wording follows the Home Solutions grey structure
 * labour-rate agreement; each company edits or archives what it does not use.
 *
 * Rates are filled only where that agreement states them; everything else is
 * left empty so nobody is quoted a guessed price.
 */

export interface StarterClause {
  key: string;
  section: string;
  title: string;
  body: string;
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
  paymentSchedule: { milestone: string; percent: string }[];
  items: { key: string; qty?: string | null }[];
  clauses: string[];
}

const S = {
  value: 'Contract value',
  measure: 'Measurement of covered area',
  sub: 'Scope of work: substructure',
  sup: 'Scope of work: superstructure',
  grey: 'Scope of work: grey structure finishing',
  ep: 'Electrical and plumbing work',
  finish: 'Scope of work: finishing',
  reno: 'Scope of work: renovation',
  excl: 'Exclusions and extra-rate items',
  client: 'Client responsibilities',
  contractor: 'Contractor responsibilities',
  pay: 'Payment terms',
  time: 'Completion time',
  general: 'General terms',
  end: 'Termination',
  disputes: 'Disputes',
  validity: 'Validity',
};

export const STARTER_CLAUSES: StarterClause[] = [
  { key: 'value_labour', section: S.value, title: 'Labour rate', body: 'The agreed labour rate is {{rate}} per square foot (SFT) of covered area for civil works up to and including grey structure. The client supplies all construction material. The final contract value is the measured covered area multiplied by {{rate}}.' },
  { key: 'value_material', section: S.value, title: 'Rate with material', body: 'The agreed rate is {{rate}} per square foot (SFT) of covered area, including labour and the construction material listed in the scope. The final contract value is the measured covered area multiplied by {{rate}}.' },
  { key: 'measure_method', section: S.measure, title: 'Method', body: 'Covered area is measured outer face to outer face of external walls on each floor, including stair hall and toilets.' },
  { key: 'measure_mumty', section: S.measure, title: 'Mumty shades', body: 'The covered area includes the Mumty. Mumty shades are not included; they are jointly measured on completion and charged at the same rate per SFT.' },
  { key: 'measure_tanks', section: S.measure, title: 'Boundary wall and tanks', body: 'Front boundary wall, underground water tank, septic tank and overhead water tank are included in the covered area and the rate. No separate charge applies to them.' },
  { key: 'measure_final', section: S.measure, title: 'Final measurement', body: 'Final area is jointly measured by both parties on site and signed. If it differs from {{area}}, the contract value is adjusted at the same rate.' },
  { key: 'scope_general', section: S.sub, title: 'Basis', body: 'All work is executed as per the approved architectural and structural drawings. Labour, tools, shuttering (plywood formwork), scaffolding and mixer are provided by the contractor.' },
  { key: 'scope_sub', section: S.sub, title: 'Substructure items', body: '1. Layout and marking of foundation as per drawings.\n2. Lean concrete (PCC) under foundations as per drawings.\n3. Footings (strip / isolated / raft) as per structural design.\n4. Brick masonry up to plinth level in cement sand mortar 1:5.\n5. Plinth beam and DPC as per drawings.\n6. Underground water tank and septic tank as per drawings.' },
  { key: 'scope_sup', section: S.sup, title: 'Superstructure items', body: '1. RCC columns, beams, lintels and band beams as per structural design.\n2. Brick masonry 4½" and 9" walls up to ceiling level in cement sand mortar 1:5.\n3. Fixing of door frames (chokhats) supplied by the client.\n4. RCC roof slabs of all floors and Mumty.\n5. Staircase in RCC as per drawings.\n6. Brick masonry parapet wall.\n7. Overhead water tank as per drawings.\n8. Front boundary wall as per drawings.' },
  { key: 'scope_grey', section: S.grey, title: 'Grey finishing items', body: '1. All internal and external cement plaster, plain finish (no designs, grooves or mouldings).\n2. Ceiling plaster.\n3. Kacha floor (PCC 1:4:8) on the ground floor only, side passages and ramp.\nWork is complete when the plaster work and ground floor kacha floor are finished and the site is cleared of the contractor\'s debris.' },
  { key: 'ep_scope', section: S.ep, title: 'Electrical and plumbing labour', body: 'All electrical and plumbing labour from start to final completion is included for a separate lump sum. The client supplies all electrical and plumbing material, fittings and accessories.\n1. Electrical, grey stage: conduits, back boxes and DB boxes in walls and slabs as per electrical drawings.\n2. Plumbing, grey stage: water supply, drainage and sewerage pipes in walls, floors and slabs, connections to the tanks and septic tank, pressure testing of water lines before plaster.\n3. Electrical, final stage: wiring, distribution boards and breakers, switches, sockets, light fittings, fans and accessories, testing and commissioning.\n4. Plumbing, final stage: taps, mixers, showers, washbasins, WCs, kitchen sink, geysers, water pumps and sanitary accessories, testing for leaks.\nFinal-stage fixing is done when the client\'s finishing works allow, and may continue after the grey structure completion date.' },
  { key: 'ep_payment', section: S.ep, title: 'Electrical and plumbing payments', body: 'The electrical and plumbing lump sum is paid separately: 40% when grey-stage work starts, 30% when grey-stage work is complete before plaster, and 30% when final fixing of all accessories is complete and tested.' },
  { key: 'finish_scope', section: S.finish, title: 'Finishing basis', body: 'Finishing work is executed as per the approved drawings and the finishes selected by the client in writing. Each item is measured on site on completion and charged at the quoted rate.' },
  { key: 'reno_scope', section: S.reno, title: 'Renovation basis', body: 'Renovation work is limited to the items listed in this quotation. Any hidden defect found after opening walls, floors or ceilings is reported to the client and repaired only on the client\'s written order at an agreed rate.' },
  { key: 'excl_list', section: S.excl, title: 'Not included', body: 'The following are not included in the rate. They are done only on the client\'s written order at the quoted extra rates or at market rates agreed in writing.\n1. Excavation, backfilling, dareshi and compaction.\n2. Waterproofing and roof treatment, thermopore sheets.\n3. Flooring (tile, marble) and skirting.\n4. Electrical and plumbing material, fittings and accessories.\n5. Woodwork, doors, windows, cupboards, grills, steel work.\n6. False ceiling, paint, putty and any design or decorative plaster.\n7. Any work outside the boundary wall, except the ramp.\n8. Approvals, society fees, permits and utility connections.' },
  { key: 'excl_change', section: S.excl, title: 'Change orders', body: 'Any change from the approved drawings is done only through a written change order signed by both parties, stating the cost and time effect.' },
  { key: 'client_labour', section: S.client, title: 'Client duties (labour rate)', body: '1. Hand over clear, vacant possession of the plot.\n2. Provide approved architectural and structural drawings before start of work.\n3. Supply all construction material (cement, sand, crush, bricks, steel, water, binding wire etc.) on site on time, as per the contractor\'s material requirement list.\n4. Provide water and electricity on site, and pay society dues and utility bills.\n5. Provide a watchman and be responsible for security of material on site.\n6. Carry out curing (tarai) of concrete and masonry as advised by the contractor.\n7. Obtain all approvals and permits.\n8. Make payments as per the payment schedule.' },
  { key: 'client_material', section: S.client, title: 'Client duties (with material)', body: '1. Hand over clear, vacant possession of the plot.\n2. Provide approved architectural and structural drawings before start of work.\n3. Provide water and electricity on site, and pay society dues and utility bills.\n4. Obtain all approvals and permits.\n5. Make payments as per the payment schedule.' },
  { key: 'contractor_duties', section: S.contractor, title: 'Contractor duties', body: '1. Provide skilled and unskilled labour, supervision, tools, plywood shuttering, scaffolding and concrete mixer machine up to completion.\n2. Execute work as per drawings and good construction practice: true lines, levels and plumb; concrete mixes as per structural design.\n3. Give the client a written material requirement list at least 3 days before each material is needed.\n4. Use material economically.\n5. Be responsible for the safety, conduct, wages and accommodation of its labour.\n6. Inform the client before each slab casting so the client or its engineer can check steel and shuttering.' },
  { key: 'contractor_defects', section: S.contractor, title: 'Defects liability', body: 'The contractor repairs, at its own labour cost, any defect in its workmanship reported within 120 days of completion. Cracks due to settlement, poor material or inadequate curing by the client are excluded.' },
  { key: 'pay_terms', section: S.pay, title: 'Milestone payments', body: 'Payments are a percentage of the main work value as per the payment schedule. Each milestone is paid within 2 days of joint verification; slab payments are made one day before or on the day of slab casting. The last payment is adjusted for the final jointly measured area and any approved change orders.' },
  { key: 'time_grey', section: S.time, title: 'Completion period', body: 'The work will be completed within 120 days from the date of advance payment. This period is extended for delay in payment, delay in material supply or drawings by the client, change orders, public holidays (Eid etc.), and rain or weather that stops work. The contractor informs the client of each such delay in writing (message or letter).' },
  { key: 'general_delay', section: S.general, title: 'Late payment', body: 'If a payment is delayed more than 7 days, the contractor may stop work until paid, and idle labour is charged at the quoted rate.' },
  { key: 'general_material', section: S.general, title: 'Client material', body: 'The contractor is not responsible for quality of material supplied by the client, but must report visibly defective material before using it.' },
  { key: 'general_other', section: S.general, title: 'Contingencies and fees', body: 'Contingencies: none, unless agreed in writing. Rates are for construction work only and do not include approval fees or special services.' },
  { key: 'end_notice', section: S.end, title: 'Termination', body: '1. Either party may terminate by 15 days written notice if the other party seriously breaches the agreement and does not correct the breach within that notice period.\n2. On termination, both parties jointly measure the work done. The client pays for all work done at the agreed rate, less payments already made. The contractor removes its tools and shuttering.\n3. Advance paid for work not yet done is refunded or adjusted against work done.' },
  { key: 'disputes', section: S.disputes, title: 'Disputes', body: 'Any dispute is first settled by mutual discussion. If not settled within 15 days, it is referred to an arbitrator agreed by both parties under the Arbitration Act, 1940.' },
  { key: 'validity', section: S.validity, title: 'Validity', body: 'This quotation is valid until {{valid_until}}. Rates may be revised after that date.' },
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
  { key: 'tile', name: 'Tile / marble flooring with skirting', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'Laying of tiles or marble with skirting, as per the client\'s selection.', clauses: ['finish_scope'] },
  { key: 'paint', name: 'Paint and putty', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'Surface preparation, putty and paint, number of coats as agreed.', clauses: ['finish_scope'] },
  { key: 'ceiling', name: 'False ceiling', kind: 'work', unit: 'SFT', calcType: 'qty_rate', defaultRate: null, details: 'False ceiling as per the approved design.', clauses: ['finish_scope'] },
  { key: 'woodwork', name: 'Doors, windows and woodwork', kind: 'work', unit: 'Lump sum', calcType: 'fixed', defaultRate: null, details: 'Doors, windows, cupboards and woodwork as per the agreed schedule.', clauses: ['finish_scope'] },
  { key: 'cement', name: 'Cement', kind: 'material', unit: 'Bag', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'steel', name: 'Steel / Saria', kind: 'material', unit: 'Tonne', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'bricks', name: 'Bricks', kind: 'material', unit: 'Per 1,000', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'sand', name: 'Sand / Rait', kind: 'material', unit: 'CFT', calcType: 'qty_rate', defaultRate: null, details: null },
  { key: 'crush', name: 'Crush / Bajri', kind: 'material', unit: 'CFT', calcType: 'qty_rate', defaultRate: null, details: null },
];

const GREY_SCHEDULE = [
  { milestone: 'Advance on signing of agreement', percent: '15' },
  { milestone: 'Plinth beam and DPC complete', percent: '10' },
  { milestone: 'Ground floor roof slab cast', percent: '15' },
  { milestone: 'First floor brickwork up to lintel level', percent: '10' },
  { milestone: 'First floor roof slab cast', percent: '15' },
  { milestone: 'Mumty slab, parapet and overhead tank complete', percent: '10' },
  { milestone: 'Internal and ceiling plaster complete', percent: '15' },
  { milestone: 'External plaster and ground floor kacha complete, final measurement', percent: '10' },
];

const GREY_COMMON = ['measure_method', 'measure_mumty', 'measure_tanks', 'measure_final', 'scope_general', 'scope_sub', 'scope_sup', 'scope_grey', 'excl_list', 'excl_change'];
const CLOSING = ['pay_terms', 'time_grey', 'general_delay', 'general_material', 'general_other', 'end_notice', 'disputes', 'validity'];

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    name: 'Grey structure (labour only)',
    contractType: 'without_material',
    defaultRate: '520.00',
    baseDescription: 'Civil works up to and including grey structure on the covered area of all floors including Mumty, measured outer face to outer face. Labour, tools, plywood shuttering, scaffolding and mixer by the contractor; all construction material by the client.',
    validityDays: 30,
    paymentSchedule: GREY_SCHEDULE,
    items: [{ key: 'ep' }],
    clauses: ['value_labour', ...GREY_COMMON, 'client_labour', 'contractor_duties', 'contractor_defects', ...CLOSING],
  },
  {
    name: 'Grey structure (with material)',
    contractType: 'with_material',
    defaultRate: null,
    baseDescription: 'Civil works up to and including grey structure on the covered area of all floors including Mumty, measured outer face to outer face, including labour and construction material (cement, sand, crush, bricks, steel).',
    validityDays: 15,
    paymentSchedule: GREY_SCHEDULE,
    items: [],
    clauses: ['value_material', ...GREY_COMMON, 'client_material', 'contractor_duties', 'contractor_defects', ...CLOSING.filter((c) => c !== 'general_material')],
  },
  {
    name: 'Finishing work',
    contractType: 'custom',
    defaultRate: null,
    baseDescription: 'Finishing works as listed below, as per the approved drawings and the finishes selected by the client.',
    validityDays: 30,
    paymentSchedule: [
      { milestone: 'Advance on signing', percent: '30' },
      { milestone: 'On 50% of finishing work', percent: '40' },
      { milestone: 'On completion and handover', percent: '30' },
    ],
    items: [{ key: 'tile' }, { key: 'paint' }, { key: 'ceiling' }, { key: 'woodwork' }],
    clauses: ['finish_scope', 'excl_change', 'contractor_defects', 'general_delay', 'general_other', 'end_notice', 'disputes', 'validity'],
  },
  {
    name: 'Renovation',
    contractType: 'custom',
    defaultRate: null,
    baseDescription: 'Renovation works limited to the items listed below.',
    validityDays: 15,
    paymentSchedule: [
      { milestone: 'Advance on signing', percent: '50' },
      { milestone: 'On completion', percent: '50' },
    ],
    items: [],
    clauses: ['reno_scope', 'excl_change', 'general_delay', 'general_other', 'disputes', 'validity'],
  },
];
