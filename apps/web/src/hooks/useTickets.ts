import { useEffect, useState } from 'react';

export interface Ticket {
  id: number;
  title: string;
  description?: string;
  status: string;
  owner: { name: string };
  // add other fields as needed
}

export const useTickets = () => {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/tickets')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to fetch tickets');
        return res.json();
      })
      .then((data) => {
        setTickets(data);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, []);

  return { tickets, loading, error };
};