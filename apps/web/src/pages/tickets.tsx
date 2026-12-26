import React from 'react';
import TicketList from '../components/tickets/TicketList';
import TicketDetail from '../components/tickets/TicketDetail';

const TicketsPage: React.FC = () => {
  return (
    <div>
      <h1>Incident Tickets</h1>
      <TicketList />
      <TicketDetail />
    </div>
  );
};

export default TicketsPage;