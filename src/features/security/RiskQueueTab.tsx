import { FraudRiskQueuePanel } from '../../components/security/FraudRiskQueuePanel';

interface RiskQueueTabProps {
  canManageUsers: boolean;
  onSummaryChange: (count: number) => void;
}

export function RiskQueueTab({ canManageUsers, onSummaryChange }: RiskQueueTabProps) {
  return (
    <FraudRiskQueuePanel
      canManageUsers={canManageUsers}
      onSummaryChange={onSummaryChange}
    />
  );
}
