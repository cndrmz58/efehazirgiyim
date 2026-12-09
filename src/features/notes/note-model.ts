import { z } from 'zod'

export const noteInputSchema = z.object({
  organizationId: z.uuid('Şirket seçin.'),
  title: z.string().trim().min(1, 'Başlık girin.').max(200, 'Başlık en fazla 200 karakter olabilir.'),
  description: z.string().trim().min(1, 'Not açıklamasını girin.').max(10000, 'Açıklama en fazla 10.000 karakter olabilir.'),
})

export const noteRecordSchema = noteInputSchema.extend({
  id: z.uuid(),
  createdBy: z.uuid(),
  authorEmail: z.email(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  revision: z.number().int().positive(),
})

export type NoteInput = z.infer<typeof noteInputSchema>
export type NoteRecord = z.infer<typeof noteRecordSchema>
