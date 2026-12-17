// Тестовые данные из задания: справочник, поступления и «ответы API» маркетплейсов.
import ozon from '../../data/mock-api/ozon.json';
import wbRecalc from '../../data/mock-api/wb-recalc.json';
import wb from '../../data/mock-api/wb.json';
import products from '../../data/products.json';
import receipts from '../../data/receipts.json';
import type { OzonPayload } from './integrations/ozon.ts';
import type { WbPayload } from './integrations/wb.ts';
import type { ProductsFile, ReceiptsFile, SeedData } from './ledger.ts';

export const SEED: SeedData = {
  products: products as ProductsFile,
  receipts: receipts as ReceiptsFile,
  feeds: { ozon: ozon as OzonPayload, wb: wb as WbPayload, wbRecalc: wbRecalc as WbPayload },
};
