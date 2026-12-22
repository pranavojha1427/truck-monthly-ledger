import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyLedgerData,
  createJsonLedgerStore,
  hasMeaningfulLedgerData,
} from '../client/src/api/jsonLedgerEngine.js';

test('jsonLedgerEngine emits clean batch upserts/deletes and matches Hissab calculations', async () => {
  let state = createEmptyLedgerData();
  const capturedOps = [];
  let seq = 1;

  const store = createJsonLedgerStore({
    getDb: () => state,
    allocateId: () => 1000 + seq++,
    saveChanges: async (nextDb, ops) => {
      state = nextDb;
      capturedOps.push(ops);
    },
    storageMode: 'cloud',
  });

  const meta = await store.getMeta();
  assert.equal(meta.storage_mode, 'cloud');
  assert.equal(hasMeaningfulLedgerData(state), false);

  const { trucks } = await store.getTrucks();
  const truckId = trucks[0].id;

  // Create trips totaling Total hua = 46100
  await store.createTrip({
    truck_id: truckId,
    trip_date: '2026-11-19',
    place: 'Mankar',
    bhada: 30000,
    tel_amount: 2000,
    maal_price: 1000,
  });
  await store.createTrip({
    truck_id: truckId,
    trip_date: '2026-11-24',
    place: 'Panagarh',
    bhada: 22100,
    tel_amount: 2000,
    maal_price: 1000,
  });
  assert.equal(hasMeaningfulLedgerData(state), true);
  assert.equal(capturedOps[0].upserts[0].table, 'trips');

  // Add driver-paid extra diesel/repairs = 1100
  await store.addExpense({
    truck_id: truckId,
    expense_date: '2026-11-19',
    category: 'Extra Diesel',
    description: 'diesel',
    amount: 700,
    paid_by: 'driver',
  });
  await store.addExpense({
    truck_id: truckId,
    expense_date: '2026-11-23',
    category: 'Maintenance & Repairs',
    description: 'mistri',
    amount: 400,
    paid_by: 'driver',
  });

  // Add dated UPI collections = 17000
  await store.addDriverCollection({
    truck_id: truckId,
    collection_date: '2026-11-19',
    amount: 8000,
    payment_mode: 'UPI',
  });
  await store.addDriverCollection({
    truck_id: truckId,
    collection_date: '2026-11-22',
    amount: 9000,
    payment_mode: 'UPI',
  });

  const preview = await store.previewHissab(truckId, '2026-11', '2026-11-18', '2026-11-30');
  assert.equal(preview.total_hua, 46100);
  assert.equal(preview.kharcha_total, 1100);
  assert.equal(preview.collections_total, 17000);
  assert.equal(preview.bachat_before_khoraki, 28000);

  // Save Hissab => single atomic op batch touching hissab + 2 trips + 2 expenses + 2 collections = 7 upserts
  const { hissab } = await store.createHissab({
    truck_id: truckId,
    month_key: '2026-11',
    hissab_date: '2026-11-30',
    from_date: '2026-11-18',
    to_date: '2026-11-30',
    driver_wage_deducted: 9000,
  });
  assert.equal(hissab.closing_baki, 19000);
  const lastOp = capturedOps.at(-1);
  assert.equal(lastOp.upserts.length, 7);

  const decAfterSave = await store.getSummary(truckId, '2026-12');
  assert.equal(decAfterSave.totals.opening_baki, 19000);

  // Undo Hissab => 6 upserts (released) + 1 delete (hissab)
  await store.deleteHissab(hissab.id);
  const undoOp = capturedOps.at(-1);
  assert.equal(undoOp.upserts.length, 6);
  assert.deepEqual(undoOp.deletes, [{ table: 'hissabs', id: hissab.id }]);

  const decSummary = await store.getSummary(truckId, '2026-12');
  assert.equal(decSummary.totals.opening_baki, 28000);

  // Manual starting leftover Baki for Dec carries into Jan without double counting
  await store.updateTruck(truckId, {
    opening_baki_amount: 19000,
    opening_baki_month: '2026-12',
  });
  const decWithManual = await store.getSummary(truckId, '2026-12');
  assert.equal(decWithManual.totals.opening_baki, 47000);
  const janWithManual = await store.getSummary(truckId, '2027-01');
  assert.equal(janWithManual.totals.opening_baki, 47000);
});
