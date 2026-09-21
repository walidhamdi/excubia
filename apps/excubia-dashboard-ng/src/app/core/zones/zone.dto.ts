export interface ZoneDto {
  readonly id: string;
  readonly name: string;
  readonly companyId: string;
  readonly createdAt: string;
  readonly _count?: { readonly machines: number };
  readonly company?: { readonly id: string; readonly name: string; readonly slug: string } | null;
}
