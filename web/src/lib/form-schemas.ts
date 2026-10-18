import { z } from "zod";
import { categoryInputSchema, categoryPatchSchema, categorySchema, createPasswordConfirmationSchema, gstPercentTextSchema, lensNameInputSchema, lensNamePatchSchema, moneyPaiseSchema, paymentCreateSchema, positiveRupeeTextSchema, quantitySchema, refundCreateSchema, rupeeTextSchema, saleItemInputSchema, setupInputSchema, unitPriceTextSchema, userCreateSchema, userPatchSchema, userShopsSchema, type PasswordRole } from "../../../shared/schemas";

// Form-only composition: all input rules still come from the shared contract.
export const setupFormSchema = setupInputSchema.and(createPasswordConfirmationSchema("admin").loose());

export function createUserFormSchema(role: PasswordRole) {
  return userCreateSchema.and(createPasswordConfirmationSchema(role).loose());
}

export const userEditFormSchema = userPatchSchema.safeExtend({ shop_ids: userShopsSchema.shape.shop_ids.optional() });

export const catalogFormSchema = z.object({
  categories: z.array(categoryPatchSchema),
  lens_names: z.array(lensNamePatchSchema),
  new_category: categoryInputSchema.shape.name.optional(),
  new_lens: lensNameInputSchema.shape.name.optional()
});

const selectedItemSchema = saleItemInputSchema.safeExtend({ category_id: categorySchema.shape.id });
export const itemEditorFormSchema = z.object({
  ...selectedItemSchema.shape,
  qty: z.preprocess((value) => typeof value === "string" && value.trim() ? Number(value) : undefined, quantitySchema),
  unit_price_paise: unitPriceTextSchema,
  gst_rate_bp: gstPercentTextSchema
}).strict();

export function paymentTextFormSchema(allowUnpaid: boolean) {
  const payloadSchema = allowUnpaid ? paymentCreateSchema.safeExtend({ amount_paise: moneyPaiseSchema }) : paymentCreateSchema;
  return z.object({ ...payloadSchema.shape, amount_paise: allowUnpaid ? rupeeTextSchema : positiveRupeeTextSchema }).pipe(payloadSchema);
}

export const refundTextFormSchema = z.object({ ...refundCreateSchema.shape, amount_paise: positiveRupeeTextSchema }).pipe(refundCreateSchema);
