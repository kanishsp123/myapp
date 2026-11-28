import { hashPassword } from './auth.ts';
import { writeAuditLog, type DbInstance } from './db.ts';
import type { ComplaintCategory, ComplaintStatus, MealType } from '../src/types.ts';

function isoDaysAgo(daysAgo: number, hourOffset = 12): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hourOffset, 15, 0, 0);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

const FOOD_SAFETY_GUIDELINES = [
  {
    code: 'FSG-01',
    title: 'Hot Holding Temperature Control',
    category: 'quality',
    content:
      'All cooked hot meals including rice, curries, dal, and gravies must be maintained at or above 63°C (145°F) throughout the service window. Chafing dishes and bain-marie units must be verified with a sanitized probe thermometer every 45 minutes; any batch falling below 57°C for more than 2 hours must be discarded.',
    source_reference: 'FSSAI Catering Hygiene Standard §4.2 — Thermal Holding Controls',
  },
  {
    code: 'FSG-02',
    title: 'Cold Storage & Dairy Preservation',
    category: 'quality',
    content:
      'Perishable dairy items (curd, paneer, milk, buttermilk) and cut salads must be stored below 5°C (41°F) with FIFO date-labeling. Sour odor, gas separation, or temperature excursions above 8°C mandate immediate quarantine and batch disposal before dining service.',
    source_reference: 'FSSAI Schedule IV Part II §5.1 — Cold Chain & Dairy Storage',
  },
  {
    code: 'FSG-03',
    title: 'Utensil & Dining Tray Sanitization Protocol',
    category: 'hygiene',
    content:
      'Stainless-steel trays, tumblers, and serving ladles must undergo a three-stage wash: hot detergent wash (≥55°C), clean potable rinse, and chemical or thermal sanitization (≥82°C for 30 seconds), followed by complete air-drying on inverted slatted racks. Wet-stacked trays or oily film indicate dishwasher booster failure.',
    source_reference: 'Campus Mess Sanitation Manual §2.4 — Dishwashing & Air-Drying',
  },
  {
    code: 'FSG-04',
    title: 'Foreign Object Prevention & Hair Restraint',
    category: 'hygiene',
    content:
      'All kitchen and serving line personnel must wear hairnets, food-grade disposable gloves when handling ready-to-eat items, and clean aprons. Steel wool scrubbers are prohibited inside food prep zones; any foreign object report (hair, plastic, staple, stone) requires immediate tray-line halt and batch inspection.',
    source_reference: 'FSSAI Catering Hygiene Standard §7.3 — Personal Hygiene & Physical Hazards',
  },
  {
    code: 'FSG-05',
    title: 'Pest Exclusion & Waste Handling',
    category: 'hygiene',
    content:
      'Dining halls and preparation kitchens must maintain sealed fly-screens, air curtains at entry doors, and covered foot-operated waste bins emptied every 30 minutes. Sighting of flies, cockroaches, or rodents near serving counters triggers a mandatory deep-clean and licensed pest-control service within 24 hours.',
    source_reference: 'ISO 22000 Prerequisite Program §12 — Pest Control & Waste Management',
  },
  {
    code: 'FSG-06',
    title: 'Oil Quality & Deep-Frying Limits',
    category: 'quality',
    content:
      'Cooking oil used for pooris, parathas, pakoras, and snacks must not exceed 25% Total Polar Compounds (TPC) and may not be reheated more than three times. Darkened, foaming, or acrid-smelling oil must be replaced immediately and logged in the kitchen oil-disposal register.',
    source_reference: 'FSSAI RUCO Directive §3.1 — Edible Oil Reuse Limits',
  },
  {
    code: 'FSG-07',
    title: 'Potable Water & Beverage Dispenser Hygiene',
    category: 'hygiene',
    content:
      'Drinking water coolers, RO dispensers, and tea/coffee urns must be descaled weekly and tested monthly for TDS (<300 ppm) and coliform absence. Drip trays and nozzles must be sanitized after every meal shift to prevent biofilm buildup.',
    source_reference: 'Campus Health & Water Safety SOP §6.2 — Potable Water Systems',
  },
  {
    code: 'FSG-08',
    title: 'Standardized Portion Calibration & Refill SLA',
    category: 'quantity',
    content:
      'Main protein dishes (paneer, eggs, chicken, pulses) and staple sides must be dispensed using calibrated serving ladles matching the published mess menu weight chart. Counter stockouts occurring more than 20 minutes before meal closing require backup batch replenishment within 12 minutes.',
    source_reference: 'Hostel Mess Operations Charter §9.1 — Portion Standards & Replenishment SLA',
  },
];

interface SeedComplaintInput {
  category: ComplaintCategory;
  meal: MealType;
  description: string;
  severity: number;
  status: ComplaintStatus;
  daysAgo: number;
  hour: number;
  staffCategory: ComplaintCategory;
  guidelineCode: string;
  draftReply: string;
  approved: boolean;
  reasoning: string;
}

const SEED_COMPLAINTS: SeedComplaintInput[] = [
  // Cluster 1 (Last 7 days): 4 hygiene complaints about greasy/wet trays & soap residue at lunch/dinner
  {
    category: 'hygiene',
    meal: 'lunch',
    description: 'Several steel plates at Counter 2 still had oily grease and soap film on them when stacked wet right before lunch.',
    severity: 4,
    status: 'triaged',
    daysAgo: 1,
    hour: 13,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-03',
    draftReply: 'Thank you for flagging the oily plates at Counter 2. Our Hygiene Officer has pulled the wet-stacked tray batch for re-sanitization at 82°C per FSG-03 and is inspecting the dishwasher rinse booster today.',
    approved: false,
    reasoning: 'Direct utensil sanitization failure with chemical/grease residue poses an immediate hygiene risk.',
  },
  {
    category: 'hygiene',
    meal: 'dinner',
    description: 'The stainless steel dining trays near the main entrance were stacked wet with greasy oil residue and food spots.',
    severity: 4,
    status: 'in_progress',
    daysAgo: 2,
    hour: 20,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-03',
    draftReply: 'We apologize for the improperly cleaned dining trays at dinner. The dishwashing line temperature has been audited per FSG-03 and fresh air-dried trays have been placed at all counters.',
    approved: true,
    reasoning: 'Repeated report of greasy, wet-stacked steel trays indicates a systemic dishwashing temperature issue.',
  },
  {
    category: 'hygiene',
    meal: 'lunch',
    description: 'Found oily residue and leftover dal stains on three steel plates at the lunch tray rack; trays were dripping wet.',
    severity: 4,
    status: 'triaged',
    daysAgo: 3,
    hour: 13,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-03',
    draftReply: 'We are sorry you encountered stained, wet trays during lunch. Our sanitation team has been assigned to recalibrate the detergent cycle and enforce inverted rack air-drying under FSG-03.',
    approved: false,
    reasoning: 'Unsanitized plates with visible food residue violate utensil hygiene protocol FSG-03.',
  },
  {
    category: 'hygiene',
    meal: 'dinner',
    description: 'Water glasses and steel plates smelled like detergent and had oily film during dinner service.',
    severity: 3,
    status: 'in_progress',
    daysAgo: 5,
    hour: 21,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-03',
    draftReply: 'Thank you for reporting the detergent smell on glasses and plates. We have flushed the final rinse nozzles and re-sanitized the dinnerware stack per FSG-03.',
    approved: true,
    reasoning: 'Chemical rinse residue on eating surfaces requires dishwashing rinse-cycle verification.',
  },

  // Cluster 2 (Last 7 days): 4 quality complaints about cold/undercooked rice and lukewarm dal
  {
    category: 'quality',
    meal: 'dinner',
    description: 'The steamed rice at dinner was half-cooked with hard grains in the center and the dal was barely lukewarm.',
    severity: 4,
    status: 'triaged',
    daysAgo: 0,
    hour: 20,
    staffCategory: 'quality',
    guidelineCode: 'FSG-01',
    draftReply: 'Thank you for letting us know about the undercooked rice and lukewarm dal at dinner. Head Chef Vikram has checked the steam kettle timer and bain-marie heating element to keep hot holding above 63°C per FSG-01.',
    approved: false,
    reasoning: 'Undercooked staple grain paired with sub-threshold hot holding temperature affects both palatability and safety.',
  },
  {
    category: 'quality',
    meal: 'lunch',
    description: 'Lunch jeera rice was hard and undercooked, and the sambar served in the chafing dish was cold.',
    severity: 3,
    status: 'in_progress',
    daysAgo: 2,
    hour: 13,
    staffCategory: 'quality',
    guidelineCode: 'FSG-01',
    draftReply: 'We apologize for the hard jeera rice and cold sambar. The kitchen team has adjusted the steam-cook batch timing and is logging 45-minute probe temperatures per FSG-01.',
    approved: true,
    reasoning: 'Cold chafing dish indicates hot-holding temperature drop below the 63°C threshold.',
  },
  {
    category: 'quality',
    meal: 'dinner',
    description: 'Plain rice served after 8:30 PM was cold and undercooked in lumps, and the rajma curry was lukewarm.',
    severity: 3,
    status: 'triaged',
    daysAgo: 4,
    hour: 21,
    staffCategory: 'quality',
    guidelineCode: 'FSG-01',
    draftReply: 'Sorry for the cold, clumpy rice and lukewarm rajma late in the dinner shift. We have instituted a fresh 8:15 PM batch swap and thermal check under FSG-01.',
    approved: false,
    reasoning: 'Late-shift thermal degradation and inconsistent rice steaming.',
  },
  {
    category: 'quality',
    meal: 'lunch',
    description: 'Steamed rice was soggy on top and raw at the bottom, plus the dal tadka had gone lukewarm by 1:15 PM.',
    severity: 3,
    status: 'resolved',
    daysAgo: 6,
    hour: 13,
    staffCategory: 'quality',
    guidelineCode: 'FSG-01',
    draftReply: 'Thank you for the detailed report. The rice steamer pressure valve has been serviced and hot-holding checks were enforced across lunch counters per FSG-01.',
    approved: true,
    reasoning: 'Equipment calibration issue causing uneven rice cooking and low holding temperature.',
  },

  // Cluster 3 (Last 7 days): 3 quantity complaints about breakfast poha/eggs running out early
  {
    category: 'quantity',
    meal: 'breakfast',
    description: 'Boiled eggs and poha ran out at 8:40 AM even though breakfast runs until 9:30 AM, and no refill arrived.',
    severity: 3,
    status: 'triaged',
    daysAgo: 1,
    hour: 9,
    staffCategory: 'quantity',
    guidelineCode: 'FSG-08',
    draftReply: 'We apologize that eggs and poha ran out before breakfast closed. Our Serving Supervisor has increased the 8:30 AM backup batch allocation to meet the 12-minute refill SLA in FSG-08.',
    approved: false,
    reasoning: 'Stockout 50 minutes before closing breaches the replenishment SLA.',
  },
  {
    category: 'quantity',
    meal: 'breakfast',
    description: 'Breakfast poha and boiled eggs finished before 8:50 AM again; late-morning students only got plain bread.',
    severity: 3,
    status: 'in_progress',
    daysAgo: 3,
    hour: 9,
    staffCategory: 'quantity',
    guidelineCode: 'FSG-08',
    draftReply: 'Thank you for reporting the repeat breakfast shortage. We have adjusted headcount projections for peak 8:30–9:15 AM traffic and staged reserve egg trays per FSG-08.',
    approved: true,
    reasoning: 'Repeated breakfast stockout indicates under-forecasted headcount for the second hour.',
  },
  {
    category: 'quantity',
    meal: 'breakfast',
    description: 'Counter ran out of poha and eggs by 8:45 AM and serving staff reduced spoon portions to half the normal amount.',
    severity: 3,
    status: 'open',
    daysAgo: 5,
    hour: 9,
    staffCategory: 'quantity',
    guidelineCode: 'FSG-08',
    draftReply: 'We are sorry about the smaller portions and early stockout of poha and eggs. Standard calibrated ladles and an earlier backup cooking trigger have been mandated under FSG-08.',
    approved: false,
    reasoning: 'Unstandardized ladle reduction and early counter stockout violate FSG-08.',
  },

  // Additional high-severity & diverse historical complaints across weeks 2-5 (19 more -> 30 total)
  {
    category: 'hygiene',
    meal: 'lunch',
    description: 'Found a small piece of blue plastic wrapper inside the mixed vegetable curry during lunch.',
    severity: 5,
    status: 'in_progress',
    daysAgo: 1,
    hour: 13,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-04',
    draftReply: 'We take foreign object reports extremely seriously. The mixed vegetable batch was immediately pulled and inspected per FSG-04, and all ingredient unwrapping is now restricted to the dry-prep station.',
    approved: true,
    reasoning: 'Physical contamination (plastic inside cooked food) is a Severity 5 food-safety hazard.',
  },
  {
    category: 'quality',
    meal: 'lunch',
    description: 'The curd served in the raita tasted noticeably sour and fizzy, likely left unrefrigerated too long.',
    severity: 5,
    status: 'resolved',
    daysAgo: 4,
    hour: 14,
    staffCategory: 'quality',
    guidelineCode: 'FSG-02',
    draftReply: 'Thank you for alerting us immediately. The entire curd batch was quarantined and discarded per FSG-02, and the dairy chiller thermostat has been reset to 3.5°C.',
    approved: true,
    reasoning: 'Spoiled dairy poses acute foodborne illness risk (Severity 5) and violates FSG-02 cold storage limits.',
  },
  {
    category: 'hygiene',
    meal: 'dinner',
    description: 'Houseflies were swarming around the uncovered sweet gulab jamun tray and open dustbin near Exit B.',
    severity: 4,
    status: 'resolved',
    daysAgo: 8,
    hour: 20,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-05',
    draftReply: 'We apologize for the flies near the dessert counter. Sneeze-guard lids were restored, waste bins relocated with foot-operated lids, and evening pest-control fogging was completed per FSG-05.',
    approved: true,
    reasoning: 'Active pest presence near ready-to-eat uncovered desserts violates FSG-05.',
  },
  {
    category: 'quality',
    meal: 'breakfast',
    description: 'Pooris served at Sunday breakfast were dripping with dark, bitter-smelling oil that tasted burnt.',
    severity: 4,
    status: 'resolved',
    daysAgo: 9,
    hour: 9,
    staffCategory: 'quality',
    guidelineCode: 'FSG-06',
    draftReply: 'Thank you for flagging the frying oil quality. We tested TPC levels, immediately replaced the fryer oil, and updated the kitchen oil-change log in compliance with FSG-06.',
    approved: true,
    reasoning: 'Dark acrid oil indicates excessive thermal degradation beyond FSSAI RUCO limits (FSG-06).',
  },
  {
    category: 'hygiene',
    meal: 'lunch',
    description: 'Water cooler #2 near the north wing has mossy green buildup around the tap nozzle and tastes metallic.',
    severity: 4,
    status: 'resolved',
    daysAgo: 10,
    hour: 12,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-07',
    draftReply: 'Water cooler #2 was taken offline immediately for descaling, nozzle sanitization, and RO filter cartridge replacement per FSG-07. TDS tested nominal at 115 ppm.',
    approved: true,
    reasoning: 'Visible biofilm on potable water dispenser nozzle requires immediate sanitization per FSG-07.',
  },
  {
    category: 'quantity',
    meal: 'dinner',
    description: 'Paneer butter masala had mostly gravy with only two tiny cubes of paneer per serving.',
    severity: 2,
    status: 'resolved',
    daysAgo: 11,
    hour: 20,
    staffCategory: 'quantity',
    guidelineCode: 'FSG-08',
    draftReply: 'Thank you for the feedback on paneer portioning. Serving staff have been retrained to stir the vessel evenly and use the calibrated 120g ladle per FSG-08.',
    approved: true,
    reasoning: 'Protein portion inconsistency affecting student meal value.',
  },
  {
    category: 'hygiene',
    meal: 'breakfast',
    description: 'Serving staff member at the bread counter was handling buttered toast with bare hands and no hairnet.',
    severity: 4,
    status: 'resolved',
    daysAgo: 12,
    hour: 8,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-04',
    draftReply: 'We appreciate you reporting this lapse. All breakfast line staff completed a mandatory refresher on disposable gloves and hair restraints under FSG-04.',
    approved: true,
    reasoning: 'Direct bare-hand contact with ready-to-eat food violates personal hygiene policy FSG-04.',
  },
  {
    category: 'other',
    meal: 'lunch',
    description: 'Biometric mess card scanner at Gate 1 froze for 15 minutes causing a huge queue outside the dining hall.',
    severity: 2,
    status: 'resolved',
    daysAgo: 13,
    hour: 13,
    staffCategory: 'other',
    guidelineCode: 'FSG-08',
    draftReply: 'Apologies for the lunch entry delay. IT maintenance rebooted the Gate 1 terminal and deployed a backup manual check-in tablet during peak hours.',
    approved: true,
    reasoning: 'Operational throughput bottleneck rather than food safety defect.',
  },
  {
    category: 'quality',
    meal: 'dinner',
    description: 'Rotis were rubbery and cold because the hot-case lid was left propped open all evening.',
    severity: 2,
    status: 'resolved',
    daysAgo: 14,
    hour: 20,
    staffCategory: 'quality',
    guidelineCode: 'FSG-01',
    draftReply: 'Thank you for pointing this out. We repaired the hot-case spring hinge and instructed floor staff to keep chapati warmers closed between refills per FSG-01.',
    approved: true,
    reasoning: 'Minor food quality degradation due to heat loss in serving warmer.',
  },
  {
    category: 'hygiene',
    meal: 'dinner',
    description: 'Found a strand of hair in the veg biryani served at Counter 1.',
    severity: 4,
    status: 'resolved',
    daysAgo: 15,
    hour: 20,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-04',
    draftReply: 'We sincerely apologize for the hair found in your biryani. Supervisors conducted an immediate hairnet compliance check across prep and serving teams per FSG-04.',
    approved: true,
    reasoning: 'Physical contaminant in ready-to-eat meal violates FSG-04.',
  },
  {
    category: 'quality',
    meal: 'lunch',
    description: 'Chole curry was excessively salty to the point that most tables left their bowls untouched.',
    severity: 3,
    status: 'resolved',
    daysAgo: 17,
    hour: 13,
    staffCategory: 'quality',
    guidelineCode: 'FSG-01',
    draftReply: 'We apologize for the over-salted chole. Our Head Chef has implemented mandatory pre-service tasting sign-offs by two senior cooks before counters open.',
    approved: true,
    reasoning: 'Widespread culinary quality defect causing significant food waste.',
  },
  {
    category: 'quantity',
    meal: 'lunch',
    description: 'Fruit salad bowl was completely empty by 1:25 PM on Wednesday with half the batch still arriving from labs.',
    severity: 2,
    status: 'resolved',
    daysAgo: 18,
    hour: 13,
    staffCategory: 'quantity',
    guidelineCode: 'FSG-08',
    draftReply: 'Thanks for letting us know. We now reserve 30% of seasonal fruit bowls for the 1:15 PM lab-release wave per FSG-08.',
    approved: true,
    reasoning: 'Scheduling mismatch between late lab dismissal and side-dish replenishment.',
  },
  {
    category: 'other',
    meal: 'dinner',
    description: 'Two ceiling fans above tables 14–18 are not working, making the dining corner very stuffy.',
    severity: 2,
    status: 'resolved',
    daysAgo: 19,
    hour: 20,
    staffCategory: 'other',
    guidelineCode: 'FSG-05',
    draftReply: 'Maintenance replaced the faulty fan capacitors above tables 14–18 and verified airflow across the dining bay.',
    approved: true,
    reasoning: 'Facility comfort maintenance issue in dining hall.',
  },
  {
    category: 'quality',
    meal: 'breakfast',
    description: 'Milk served with cornflakes had a slight curdled smell and small lumps floating on top.',
    severity: 5,
    status: 'resolved',
    daysAgo: 21,
    hour: 8,
    staffCategory: 'quality',
    guidelineCode: 'FSG-02',
    draftReply: 'Thank you for reporting the curdled milk immediately. The urn was removed from service, sanitized, and our dairy vendor batch temperature audit was escalated per FSG-02.',
    approved: true,
    reasoning: 'Spoiled milk is a Severity 5 perishable dairy safety failure under FSG-02.',
  },
  {
    category: 'hygiene',
    meal: 'lunch',
    description: 'Handwash sink soap dispensers in the dining wash area were completely empty and floor was slippery.',
    severity: 3,
    status: 'resolved',
    daysAgo: 22,
    hour: 13,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-04',
    draftReply: 'Housekeeping refilled all soap dispensers, mopped the wash area dry, and added a pre-meal washroom checklist every shift.',
    approved: true,
    reasoning: 'Hygiene support facility deficiency and slip hazard.',
  },
  {
    category: 'quantity',
    meal: 'dinner',
    description: 'Special Sunday ice cream scoops were noticeably tiny compared to the posted menu portion.',
    severity: 1,
    status: 'dismissed',
    daysAgo: 24,
    hour: 21,
    staffCategory: 'quantity',
    guidelineCode: 'FSG-08',
    draftReply: 'We verified the #16 calibrated scoop size used during Sunday dinner; each serving met the 75ml standard listed on the mess menu.',
    approved: true,
    reasoning: 'Low-severity portion perception complaint; verified within menu specifications.',
  },
  {
    category: 'quality',
    meal: 'dinner',
    description: 'Aloo gobi had burnt cauliflower pieces at the bottom and tasted smoky and charred.',
    severity: 3,
    status: 'resolved',
    daysAgo: 25,
    hour: 20,
    staffCategory: 'quality',
    guidelineCode: 'FSG-01',
    draftReply: 'Sorry about the scorched aloo gobi. Kitchen cooks have been instructed to transfer vegetables cleanly without scraping pan bottoms.',
    approved: true,
    reasoning: 'Cooking execution error causing burnt taste in main vegetable dish.',
  },
  {
    category: 'hygiene',
    meal: 'breakfast',
    description: 'Tea urn nozzle had dried milk crust around the spout and drip tray was overflowing.',
    severity: 3,
    status: 'resolved',
    daysAgo: 27,
    hour: 8,
    staffCategory: 'hygiene',
    guidelineCode: 'FSG-07',
    draftReply: 'Thank you for flagging the tea urn spout. The urn was disassembled, descaled, and added to the post-shift nozzle cleaning log per FSG-07.',
    approved: true,
    reasoning: 'Beverage dispenser sanitation lapse under FSG-07.',
  },
  {
    category: 'other',
    meal: 'lunch',
    description: 'Jain / no-onion-garlic counter was not clearly labeled today, causing confusion during peak rush.',
    severity: 2,
    status: 'resolved',
    daysAgo: 29,
    hour: 13,
    staffCategory: 'other',
    guidelineCode: 'FSG-08',
    draftReply: 'We have installed permanent high-contrast acrylic signage above the Jain / special dietary counter to prevent confusion.',
    approved: true,
    reasoning: 'Dietary signage clarity issue impacting dining hall operations.',
  },
];

export function seedDatabaseIfEmpty(db: DbInstance): void {
  const userCount = (db.prepare(`SELECT COUNT(*) as cnt FROM users`).get() as { cnt: number }).cnt;
  if (userCount > 0) {
    return;
  }

  const tx = db.transaction(() => {
    // 1. Seed Users (demo accounts + additional student reporters)
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, department, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const studentPass = hashPassword('student123');
    const managerPass = hashPassword('manager123');
    const adminPass = hashPassword('admin123');

    const studentId = Number(
      insertUser.run('Aarav Sharma', 'student@messops.edu', studentPass, 'student', 'B.Tech CSE · Hostel 4', isoDaysAgo(45, 10)).lastInsertRowid
    );
    const managerId = Number(
      insertUser.run('Priya Nair', 'manager@messops.edu', managerPass, 'manager', 'Mess Operations', isoDaysAgo(60, 9)).lastInsertRowid
    );
    const adminId = Number(
      insertUser.run('Dr. Rajesh Kulkarni', 'admin@messops.edu', adminPass, 'admin', 'Dean of Student Affairs', isoDaysAgo(90, 9)).lastInsertRowid
    );
    const student2Id = Number(
      insertUser.run('Meera Krishnan', 'meera.k@messops.edu', studentPass, 'student', 'B.Tech ECE · Hostel 2', isoDaysAgo(40, 11)).lastInsertRowid
    );
    const student3Id = Number(
      insertUser.run('Rohan Deshmukh', 'rohan.d@messops.edu', studentPass, 'student', 'M.Sc Physics · Hostel 6', isoDaysAgo(35, 14)).lastInsertRowid
    );

    const reporterIds = [studentId, student2Id, student3Id];

    // 2. Seed Staff Members
    const insertStaff = db.prepare(`
      INSERT INTO staff_members (name, role_title, specialty_category, email)
      VALUES (?, ?, ?, ?)
    `);

    const staffMap = new Map<ComplaintCategory, { id: number; name: string }>();
    const staffDefs: Array<{ name: string; title: string; cat: ComplaintCategory; email: string }> = [
      { name: 'Sunita Verma', title: 'Sanitation & Hygiene Officer', cat: 'hygiene', email: 'sunita.verma@messops.edu' },
      { name: 'Chef Vikram Singh', title: 'Head Kitchen Chef', cat: 'quality', email: 'vikram.singh@messops.edu' },
      { name: 'Manoj Tiwari', title: 'Serving Line Supervisor', cat: 'quantity', email: 'manoj.tiwari@messops.edu' },
      { name: 'Kavita Joshi', title: 'Dining Hall Operations Lead', cat: 'other', email: 'kavita.joshi@messops.edu' },
    ];

    for (const s of staffDefs) {
      const id = Number(insertStaff.run(s.name, s.title, s.cat, s.email).lastInsertRowid);
      staffMap.set(s.cat, { id, name: s.name });
    }

    // 3. Seed 8 Food Safety Guidelines
    const insertGuideline = db.prepare(`
      INSERT INTO food_safety_guidelines (code, title, category, content, source_reference)
      VALUES (?, ?, ?, ?, ?)
    `);
    const guidelineMap = new Map<string, (typeof FOOD_SAFETY_GUIDELINES)[number]>();
    for (const g of FOOD_SAFETY_GUIDELINES) {
      insertGuideline.run(g.code, g.title, g.category, g.content, g.source_reference);
      guidelineMap.set(g.code, g);
    }

    // 4. Seed 30 Realistic Complaints + AI Reasoning Traces + Audit Logs
    const insertComplaint = db.prepare(`
      INSERT INTO complaints (
        complaint_code, user_id, category, ai_category, meal, description, photo_path,
        severity, status, assigned_staff_id, assigned_to_name, ai_reasoning,
        ai_draft_reply, approved_reply, reply_approved_by, reply_approved_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertTrace = db.prepare(`
      INSERT INTO ai_trace_steps (complaint_id, step_order, tool_name, tool_args_json, tool_result_json, duration_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const year = new Date().getUTCFullYear();
    const seededIdsByCat: Record<string, Array<{ code: string; desc: string }>> = {};

    // Insert oldest first so complaint codes increase chronologically
    const ordered = [...SEED_COMPLAINTS].sort((a, b) => b.daysAgo - a.daysAgo);

    ordered.forEach((item, index) => {
      const code = `MESS-${year}-${String(index + 1).padStart(4, '0')}`;
      const reporterId = reporterIds[index % reporterIds.length];
      const staff = staffMap.get(item.staffCategory)!;
      const createdAt = isoDaysAgo(item.daysAgo, item.hour);
      const updatedAt = isoDaysAgo(Math.max(0, item.daysAgo - (item.approved ? 0 : 0)), Math.min(23, item.hour + 1));

      const complaintId = Number(
        insertComplaint.run(
          code,
          reporterId,
          item.category,
          item.category,
          item.meal,
          item.description,
          null,
          item.severity,
          item.status,
          staff.id,
          staff.name,
          item.reasoning,
          item.draftReply,
          item.approved ? item.draftReply : null,
          item.approved ? managerId : null,
          item.approved ? updatedAt : null,
          createdAt,
          updatedAt
        ).lastInsertRowid
      );

      const priorSameCat = (seededIdsByCat[item.category] ?? []).slice(-3);
      const guideline = guidelineMap.get(item.guidelineCode)!;

      // Seed complete 5-step AI reasoning trace for each complaint
      const traceSteps = [
        {
          order: 1,
          tool: 'classify_complaint',
          args: { text: item.description },
          result: {
            category: item.category,
            severity: item.severity,
            reasoning: item.reasoning,
          },
          ms: 210 + (index % 90),
        },
        {
          order: 2,
          tool: 'find_similar_complaints',
          args: { text: item.description },
          result: {
            method: 'keyword_fallback',
            matches: priorSameCat.map((p, idx) => ({
              complaint_code: p.code,
              similarity: Number((0.78 - idx * 0.11).toFixed(2)),
              description: p.desc,
            })),
          },
          ms: 85 + (index % 45),
        },
        {
          order: 3,
          tool: 'lookup_food_safety_rules',
          args: { query: `${item.category} ${item.meal} ${item.description.slice(0, 80)}` },
          result: {
            citations: [
              {
                code: guideline.code,
                title: guideline.title,
                source_reference: guideline.source_reference,
                snippet: guideline.content,
              },
            ],
          },
          ms: 64 + (index % 30),
        },
        {
          order: 4,
          tool: 'assign_complaint',
          args: { id: complaintId, staff_member: staff.name },
          result: {
            assigned: true,
            staff_id: staff.id,
            staff_member: staff.name,
            specialty_category: item.staffCategory,
          },
          ms: 18,
        },
        {
          order: 5,
          tool: 'draft_reply',
          args: { id: complaintId },
          result: {
            draft_reply: item.draftReply,
            status: 'pending_manager_approval',
          },
          ms: 295 + (index % 110),
        },
      ];

      for (const step of traceSteps) {
        insertTrace.run(
          complaintId,
          step.order,
          step.tool,
          JSON.stringify(step.args),
          JSON.stringify(step.result),
          step.ms,
          createdAt
        );
      }

      if (!seededIdsByCat[item.category]) seededIdsByCat[item.category] = [];
      seededIdsByCat[item.category].push({ code, desc: item.description });

      // Audit logs for recent complaints so the audit log is immediately informative
      if (index >= ordered.length - 12) {
        writeAuditLog(db, {
          actor_id: reporterId,
          actor_name: reporterId === studentId ? 'Aarav Sharma' : reporterId === student2Id ? 'Meera Krishnan' : 'Rohan Deshmukh',
          actor_role: 'student',
          action: 'COMPLAINT_CREATED',
          entity_type: 'complaint',
          entity_id: code,
          details: { category: item.category, meal: item.meal },
          created_at: createdAt,
        });
        writeAuditLog(db, {
          actor_id: null,
          actor_name: 'MessOps AI Agent',
          actor_role: 'system',
          action: 'AI_TRIAGE_COMPLETED',
          entity_type: 'complaint',
          entity_id: code,
          details: {
            severity: item.severity,
            assigned_to: staff.name,
            guideline_cited: item.guidelineCode,
            tools_invoked: 5,
          },
          created_at: createdAt,
        });
        if (item.approved) {
          writeAuditLog(db, {
            actor_id: managerId,
            actor_name: 'Priya Nair',
            actor_role: 'manager',
            action: 'REPLY_APPROVED',
            entity_type: 'complaint',
            entity_id: code,
            details: { status: item.status },
            created_at: updatedAt,
          });
        }
      }
    });

    writeAuditLog(db, {
      actor_id: adminId,
      actor_name: 'Dr. Rajesh Kulkarni',
      actor_role: 'admin',
      action: 'SYSTEM_SEEDED',
      entity_type: 'system',
      entity_id: 'messops-v1',
      details: { complaints_seeded: ordered.length, guidelines_seeded: FOOD_SAFETY_GUIDELINES.length },
      created_at: isoDaysAgo(30, 8),
    });
  });

  tx();
}
