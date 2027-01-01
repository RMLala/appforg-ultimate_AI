import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { can } from '../domain/domain';
import type {
  BlueprintStatus,
  MemberRecord,
  OperationKind,
  OperationPriority,
  OperationStatus,
  ProjectStage,
  WorkspaceState,
} from '../types';
import { BlueprintView } from './BlueprintView';
import { OperationsView } from './OperationsView';
import { ProjectsView, type RegisterProjectProductInput } from './ProjectsView';
import { TabBar } from './ui';

export type ProductionTab = 'conception' | 'projets' | 'operations';

export function ProductionHubView({
  state,
  member,
  initialTab = 'projets',
  aiUser,
  aiAuthBusy = false,
  onSignInAi,
  initialLeadId,
  initialClientId,
  onClearPreset,
  onSaveBlueprint,
  onDeleteBlueprint,
  onCreateQuoteFromBlueprint,
  onCreateProjectFromBlueprint,
  onCreateProductFromBlueprint,
  onPrintBlueprint,
  onShareBlueprint,
  onOpenAssistant,
  workerConnected,
  onCreateProject,
  onUpdateProject,
  onAdvanceProject,
  onRegisterProjectProduct,
  onEmitLicenseForProduct,
  onCreateOperation,
  onUpdateOperation,
  notify,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  initialTab?: ProductionTab;
  aiUser?: User | null;
  aiAuthBusy?: boolean;
  onSignInAi?: () => Promise<void>;
  initialLeadId?: string;
  initialClientId?: string;
  onClearPreset?: () => void;
  onSaveBlueprint: (
    existingId: string | null,
    payload: {
      appName: string;
      productCode?: string;
      status: BlueprintStatus;
      leadId?: string;
      clientId?: string;
      productId?: string;
      projectId?: string;
      quoteId?: string;
      estimatedPrice: number;
      specJson: string;
    }
  ) => Promise<{ id: string; number: string } | null>;
  onDeleteBlueprint: (id: string, label: string) => Promise<void>;
  onCreateQuoteFromBlueprint: (data: {
    blueprintId: string;
    clientId: string;
    notes: string;
    lines: Array<{ productId: string; designation: string; qty: string; price: string; discount: string }>;
  }) => void;
  onCreateProjectFromBlueprint: (bp: {
    id: string;
    name: string;
    personal?: boolean;
    clientId?: string;
    notes: string;
  }) => Promise<string | null>;
  onCreateProductFromBlueprint: (bp: {
    id: string;
    identifiant: string;
    name: string;
    price: number;
    cloudEnabled: boolean;
    workspaceEnabled: boolean;
    collaborationEnabled: boolean;
    maxUsers: number;
    maxDevices: number;
    description: string;
  }) => Promise<string | null>;
  onPrintBlueprint: (bp: WorkspaceState['blueprints'][number]) => void;
  onShareBlueprint: (bp: WorkspaceState['blueprints'][number]) => void;
  onOpenAssistant?: (prompt: string) => void;
  workerConnected?: boolean;
  onCreateProject: (d: {
    name: string;
    personal: boolean;
    clientId?: string;
    orderId?: string;
    deadline?: string;
    assignee?: string;
    notes?: string;
  }) => Promise<boolean>;
  onUpdateProject: (
    id: string,
    patch: Partial<{ name: string; stage: ProjectStage; deadline: string; assignee: string; notes: string }>
  ) => Promise<boolean>;
  onAdvanceProject: (id: string, comment: string) => Promise<boolean>;
  onRegisterProjectProduct?: (
    projectId: string,
    data: RegisterProjectProductInput
  ) => Promise<{ productId: string; productCode: string } | null>;
  onEmitLicenseForProduct?: (productId: string) => void;
  onCreateOperation: (d: {
    kind: OperationKind;
    title: string;
    description: string;
    priority: OperationPriority;
    clientId?: string;
    productId?: string;
    licenseId?: string;
    orderId?: string;
    projectId?: string;
    version?: string;
    downloadUrl?: string;
    assignee?: string;
    dueDate?: string;
  }) => Promise<boolean>;
  onUpdateOperation: (
    id: string,
    patch: Partial<{
      status: OperationStatus;
      priority: OperationPriority;
      assignee: string;
      resolution: string;
      version: string;
      downloadUrl: string;
      dueDate: string;
    }>
  ) => Promise<boolean>;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const canConception = can(member.role, 'conception', 'r');
  const canProjects = can(member.role, 'projets', 'r');
  const canOperations = can(member.role, 'operations', 'r');

  const availableTabs: Array<{ id: ProductionTab; label: string; count: number }> = [
    ...(canConception ? [{ id: 'conception' as const, label: 'Conceptions CDC', count: state.blueprints.length }] : []),
    ...(canProjects ? [{ id: 'projets' as const, label: 'Projets', count: state.projects.length }] : []),
    ...(canOperations ? [{ id: 'operations' as const, label: 'Livraisons SAV', count: state.operations.length }] : []),
  ];

  const resolveTab = (requested: ProductionTab): ProductionTab => {
    if (availableTabs.some((t) => t.id === requested)) return requested;
    return availableTabs[0]?.id || 'projets';
  };

  const [tab, setTab] = useState<ProductionTab>(() => resolveTab(initialTab));

  useEffect(() => {
    setTab(resolveTab(initialTab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  useEffect(() => {
    if ((initialLeadId || initialClientId) && canConception) {
      setTab('conception');
    }
  }, [initialLeadId, initialClientId, canConception]);

  return (
    <div className="space-y-4">
      {availableTabs.length > 1 && (
        <TabBar active={tab} onChange={setTab} tabs={availableTabs} />
      )}

      {tab === 'conception' && canConception && (
        <BlueprintView
          state={state}
          member={member}
          aiUser={aiUser}
          aiAuthBusy={aiAuthBusy}
          onSignInAi={onSignInAi}
          initialLeadId={initialLeadId}
          initialClientId={initialClientId}
          onClearPreset={onClearPreset}
          onSaveBlueprint={onSaveBlueprint}
          onDeleteBlueprint={onDeleteBlueprint}
          onCreateQuoteFromBlueprint={onCreateQuoteFromBlueprint}
          onCreateProjectFromBlueprint={onCreateProjectFromBlueprint}
          onCreateProductFromBlueprint={onCreateProductFromBlueprint}
          onPrintBlueprint={onPrintBlueprint}
          onShareBlueprint={onShareBlueprint}
          onOpenAssistant={onOpenAssistant}
          notify={notify}
        />
      )}

      {tab === 'projets' && canProjects && (
        <ProjectsView
          state={state}
          member={member}
          workerConnected={workerConnected}
          onCreateProject={onCreateProject}
          onUpdateProject={onUpdateProject}
          onAdvanceProject={onAdvanceProject}
          onRegisterProjectProduct={onRegisterProjectProduct}
          onEmitLicenseForProduct={onEmitLicenseForProduct}
        />
      )}

      {tab === 'operations' && canOperations && (
        <OperationsView
          state={state}
          member={member}
          onCreate={onCreateOperation}
          onUpdate={onUpdateOperation}
          notify={notify}
        />
      )}
    </div>
  );
}
