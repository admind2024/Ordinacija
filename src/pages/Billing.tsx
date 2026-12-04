import { useState } from 'react';
import Tabs from '../components/ui/Tabs';
import TransactionList from '../components/billing/TransactionList';
import ServiceCatalog from '../components/billing/ServiceCatalog';
import ShiftReport from '../components/billing/ShiftReport';
import ShiftClosing from '../components/billing/ShiftClosing';

type BillingTab = 'transactions' | 'zakljucenje' | 'presjek' | 'catalog';

export default function Billing() {
  const [tab, setTab] = useState<BillingTab>('transactions');

  return (
    <div>
      <Tabs
        label="Naplata"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'transactions', label: 'Transakcije' },
          { id: 'zakljucenje', label: 'Zaključenje smjene / dana' },
          { id: 'presjek', label: 'Presjek po periodu' },
          { id: 'catalog', label: 'Cjenovnik usluga' },
        ]}
      />

      {tab === 'transactions' && <TransactionList />}
      {tab === 'zakljucenje' && <ShiftClosing />}
      {tab === 'presjek' && <ShiftReport />}
      {tab === 'catalog' && <ServiceCatalog />}
    </div>
  );
}
