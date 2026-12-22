export type Category = {
  id: string;
  name: string;
  description?: string | null;
  color?: string | null;
  _count?: { incidents?: number };
};
