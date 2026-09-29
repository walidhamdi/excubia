/**
 * Pieces jointes d'un rapport d'intervention : controle AVANT envoi.
 *
 * Le serveur accepte jusqu'a ~37 Mo et range tout sous un type MIME fixe
 * (`image/jpeg`, `audio/mp4`) sans verifier le contenu : c'est donc ici que se
 * decide ce qui part. Des bornes basses evitent qu'une video choisie par erreur
 * ne sature le reseau d'atelier ou le stockage.
 */
export type AttachmentKind = 'photo' | 'audio';

export const ATTACHMENT_LIMITS: Readonly<
  Record<AttachmentKind, { readonly maxBytes: number; readonly mime: readonly string[] }>
> = {
  photo: { maxBytes: 5 * 1024 * 1024, mime: ['image/jpeg', 'image/png', 'image/webp'] },
  audio: {
    maxBytes: 2 * 1024 * 1024,
    mime: ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg'],
  },
};

export const MAX_PHOTOS = 5;

/** Message d'erreur en francais, ou null si le fichier est acceptable. */
export const validateAttachment = (file: Pick<File, 'name' | 'size' | 'type'>, kind: AttachmentKind): string | null => {
  const limit = ATTACHMENT_LIMITS[kind];
  if (!limit.mime.includes(file.type)) {
    return kind === 'photo'
      ? `« ${file.name} » n'est pas une image JPEG, PNG ou WebP.`
      : `« ${file.name} » n'est pas un fichier audio pris en charge.`;
  }
  if (file.size > limit.maxBytes) {
    return `« ${file.name} » dépasse ${Math.round(limit.maxBytes / 1024 / 1024)} Mo.`;
  }
  return null;
};

/** Contenu base64 BRUT : le serveur decode sans retirer d'en-tete `data:`. */
export const stripDataUrl = (dataUrl: string): string => dataUrl.slice(dataUrl.indexOf(',') + 1);

export const readAsBase64 = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(stripDataUrl(String(reader.result)));
    reader.onerror = () => reject(reader.error ?? new Error('Lecture du fichier impossible.'));
    reader.readAsDataURL(file);
  });
