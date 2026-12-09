import { z } from 'zod'

const optionalText = (limit: number) => z.string().trim().max(limit, `En fazla ${limit} karakter girin.`)
export const firmFieldLimits = { name: 200, contactPerson: 200, phone: 50, email: 254, address: 2000, taxOffice: 200, taxNumber: 50, notes: 2000 } as const
export const firmFields = [
  { key: 'name', multiline: false },
  { key: 'contactPerson', multiline: false },
  { key: 'phone', multiline: false },
  { key: 'email', multiline: false },
  { key: 'address', multiline: true },
  { key: 'taxOffice', multiline: false },
  { key: 'taxNumber', multiline: false },
  { key: 'notes', multiline: true },
] as const

export const firmInputSchema = z.object({
  organizationId: z.uuid('Şirket seçin.'),
  name: optionalText(firmFieldLimits.name).min(1, 'Firma adını girin.'),
  contactPerson: optionalText(firmFieldLimits.contactPerson),
  phone: optionalText(firmFieldLimits.phone),
  email: optionalText(firmFieldLimits.email).pipe(z.union([z.literal(''), z.email('Geçerli bir e-posta adresi girin.')])),
  address: optionalText(firmFieldLimits.address),
  taxOffice: optionalText(firmFieldLimits.taxOffice),
  taxNumber: optionalText(firmFieldLimits.taxNumber),
  notes: optionalText(firmFieldLimits.notes),
})

export const firmRecordSchema = firmInputSchema.extend({
  id: z.uuid(),
  createdBy: z.uuid(),
  updatedBy: z.uuid(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  revision: z.number().int().positive(),
})

export type FirmInput = z.infer<typeof firmInputSchema>
export type FirmRecord = z.infer<typeof firmRecordSchema>

export function filterFirms(firms: readonly FirmRecord[], query: string) {
  const search = query.trim().toLocaleLowerCase('tr-TR')
  return firms.filter((firm) => !search ||
    [firm.name, firm.contactPerson, firm.phone, firm.email, firm.address, firm.taxOffice, firm.taxNumber, firm.notes]
      .join(' ').toLocaleLowerCase('tr-TR').includes(search))
}
