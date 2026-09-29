import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, from, map, switchMap } from 'rxjs';
import type { UploadBody, UploadResponseDto } from './upload.dto';
import { readAsBase64, type AttachmentKind } from './attachment';

/** Televersement vers le stockage objet ; renvoie l'URL publique du fichier. */
@Injectable({ providedIn: 'root' })
export class UploadsApi {
  private readonly http = inject(HttpClient);

  upload(kind: AttachmentKind, file: File, ticketId?: string): Observable<string> {
    return from(readAsBase64(file)).pipe(
      switchMap((base64) => {
        const body: UploadBody = { base64, filename: file.name.slice(0, 255), ...(ticketId ? { ticketId } : {}) };
        return this.http.post<UploadResponseDto>(`/upload/${kind}`, body);
      }),
      map((response) => response.url),
    );
  }
}
