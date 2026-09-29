import { describe, expect, it } from 'vitest';
import { stripDataUrl, validateAttachment } from './attachment';

describe('validateAttachment', () => {
  it('accepte une photo JPEG sous 5 Mo', () => {
    expect(validateAttachment({ name: 'a.jpg', type: 'image/jpeg', size: 4 * 1024 * 1024 }, 'photo')).toBeNull();
  });

  it('refuse une image trop lourde et un type inattendu', () => {
    expect(validateAttachment({ name: 'a.jpg', type: 'image/jpeg', size: 6 * 1024 * 1024 }, 'photo')).toContain('5 Mo');
    expect(validateAttachment({ name: 'a.gif', type: 'image/gif', size: 10 }, 'photo')).toContain("n'est pas une image");
  });

  it('borne l audio a 2 Mo et refuse une video', () => {
    expect(validateAttachment({ name: 'v.m4a', type: 'audio/mp4', size: 1024 }, 'audio')).toBeNull();
    expect(validateAttachment({ name: 'v.m4a', type: 'audio/mp4', size: 3 * 1024 * 1024 }, 'audio')).toContain('2 Mo');
    expect(validateAttachment({ name: 'v.mp4', type: 'video/mp4', size: 10 }, 'audio')).not.toBeNull();
  });
});

describe('stripDataUrl', () => {
  it('retire l en-tete data: que le serveur ne sait pas decoder', () => {
    expect(stripDataUrl('data:image/png;base64,QUJD')).toBe('QUJD');
  });
});
