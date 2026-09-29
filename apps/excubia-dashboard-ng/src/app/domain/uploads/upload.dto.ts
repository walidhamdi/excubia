/** Corps de `POST /upload/photo|audio` — exactement `uploadSchema` (Joi). */
export interface UploadBody {
  readonly base64: string;
  readonly filename: string;
  readonly ticketId?: string;
}

export interface UploadResponseDto {
  readonly url: string;
  readonly filename: string;
}
