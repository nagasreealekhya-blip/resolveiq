import React from 'react';
import { useTickets } from '../../hooks/useTickets';
import { Ticket } from '../../hooks/useTickets';

const TicketList: React.FC = () => {
  const { tickets, loading, error } = useTickets();

  if (loading) return <p>Loading tickets...</p>;
  if (error) return <p style={{ color: 'red' }}>{error}</p>;

  return (
    <ul>
      {tickets.map((ticket) => (
        <li key={ticket.id} style={{ marginBottom: '1rem' }}>
          <strong>{ticket.title}</strong> – <em>{ticket.status}</em>
          <br />
          <small>Owner: {ticket.owner.name}</small>
        </li>
      ))}
    </ul>
  );
};

export default TicketList;