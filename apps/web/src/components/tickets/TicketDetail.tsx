import React, { useEffect, useState } from 'react';
import { useParams } from 'next/router';
import { useTickets } from '../../hooks/useTickets';
import { Ticket } from '../../hooks/useTickets';

const TicketDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { tickets, loading, error } = useTickets();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [summary, setSummary] = useState<string>('');
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [comment, setComment] = useState('');

  // Find ticket in tickets array (assuming it's already fetched)
  useEffect(() => {
    if (id) {
      const found = tickets.find((t) => t.id === +id);
      if (found) setTicket(found);
    }
  }, [id, tickets]);

  const handleSummarize = async () => {
    if (!ticket) return;
    setLoadingSummary(true);
    try {
      const res = await fetch(`/api/tickets/${ticket.id}/summary`, {
        method: 'POST',
      });
      const data = await res.json();
      setSummary(data.summary);
    } catch (err) {
      console.error(err);
      setSummary('Failed to get summary.');
    } finally {
      setLoadingSummary(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // TODO: POST new comment
  };

  if (!ticket) {
    return <p>Ticket not found.</p>;
  }

  return (
    <div>
      <h2>{ticket.title}</h2>
      <p>{ticket.description}</p>
      <p>
        <em>Status: {ticket.status}</em> | Owner: {ticket.owner.name}
      </p>

      <button onClick={handleSummarize} disabled={loadingSummary}>
        {loadingSummary ? 'Summarizing...' : 'Summarize with AI'}
      </button>

      {summary && <p><strong>AI Summary:</strong> {summary}</p>}

      <form onSubmit={handleSubmit}>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Add a comment..."
          rows={3}
        />
        <button type="submit">Submit Comment</button>
      </form>
    </div>
  );
};

export default TicketDetail;