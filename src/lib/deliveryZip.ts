import JSZip from 'jszip';
import type { OperationRecord, ProjectRecord, BlueprintRecord, ClientRecord, ProductRecord, WorkspaceState } from '../types';

export async function generateDeliveryZipBlob(
  operation: OperationRecord,
  state: WorkspaceState
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();

  const client = state.clients.find((c) => c.id === operation.clientId);
  const product = state.products.find((p) => p.id === operation.productId);
  const project = state.projects.find((pr) => pr.id === operation.projectId || (operation.orderId && pr.orderId === operation.orderId));
  const blueprint = state.blueprints.find(
    (bp) => bp.clientId === operation.clientId || (project && bp.clientId === project.clientId)
  );

  const deliveryData = {
    type: 'AppForge Studio Delivery Package',
    schemaVersion: 2,
    createdAt: new Date().toISOString(),
    operation: {
      id: operation.id,
      number: operation.number,
      title: operation.title,
      description: operation.description,
      version: operation.version || '1.0.0',
      status: operation.status,
      priority: operation.priority,
      downloadUrl: operation.downloadUrl,
      assignee: operation.assignee,
      dueDate: operation.dueDate,
      resolution: operation.resolution,
    },
    client: client ? { name: client.name, email: client.email, phone: client.phone, address: client.address } : null,
    product: product ? { identifiant: product.identifiant, name: product.name, type: product.type } : null,
    project: project ? { id: project.id, name: project.name, stage: project.stage, deadline: project.deadline, notes: project.notes } : null,
    blueprint: blueprint ? { id: blueprint.id, appName: blueprint.appName, status: blueprint.status, estimatedPrice: blueprint.estimatedPrice } : null,
  };

  zip.file('livraison.json', JSON.stringify(deliveryData, null, 2));

  if (project) {
    zip.file('projet-source.json', JSON.stringify(project, null, 2));
  }

  if (blueprint) {
    zip.file('specifications-cdc.json', JSON.stringify(blueprint, null, 2));
    if (blueprint.specJson) {
      try {
        const specObj = JSON.parse(blueprint.specJson);
        zip.file('cahier-des-charges.json', JSON.stringify(specObj, null, 2));
      } catch {
        zip.file('cahier-des-charges.txt', blueprint.specJson);
      }
    }
  }

  const summaryText = [
    `APPFORGE STUDIO — DOSSIER DE LIVRAISON`,
    `======================================`,
    `Référence : ${operation.number}`,
    `Titre : ${operation.title}`,
    `Version : v${operation.version || '1.0.0'}`,
    `Statut : ${operation.status}`,
    `Client : ${client?.name || 'Non spécifié'}`,
    `Produit : ${product?.name || 'Non spécifié'}`,
    `Projet source : ${project?.name || 'Aucun projet rattaché'}`,
    `Lien de téléchargement : ${operation.downloadUrl || 'Aucun'}`,
    `Date de création : ${operation.createdDay}`,
    ``,
    `Description :`,
    `${operation.description || 'Aucune description.'}`,
    ``,
    `Résolution / Notes :`,
    `${operation.resolution || 'Aucune note de résolution.'}`,
    ``,
    `Généré automatiquement par AppForge Studio Business Ultimate V3.1`,
  ].join('\n');

  zip.file('resume-livraison.txt', summaryText);

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const safeNum = operation.number.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeVer = (operation.version || '1.0.0').replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = `Livraison-${safeNum}-v${safeVer}.zip`;

  return { blob: zipBlob, filename };
}
