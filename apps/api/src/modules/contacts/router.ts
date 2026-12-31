import { PaginationQuerySchema } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  AddContactListItemsSchema,
  BulkUpdateContactsSchema,
  ContactListItemParamSchema,
  ConvertToPatientSchema,
  CreateClinicNoteSchema,
  CreateClinicPackageSchema,
  CreateContactListSchema,
  CreateContactSchema,
  IdParamSchema,
  ListContactsQuerySchema,
  UpdateContactSchema,
  UsePackageSessionSchema,
} from './schema';
import {
  addContactNote,
  addContactsToList,
  bulkUpdateContacts,
  convertContactToPatient,
  createContact,
  createContactList,
  createContactPackage,
  deleteContact,
  deleteContactList,
  getContactDetail,
  getContactListDetail,
  listContactLists,
  listContacts,
  removeContactFromList,
  updateContact,
  usePackageSessions,
} from './service';

/** Registers CRM contacts, patient sub-resources, packages, and contact-list routes under /api/v1. */
export async function registerContactsRoutes(app: FastifyInstance): Promise<void> {
  await app.register(async (contactsApp) => {
    contactsApp.addHook('preHandler', requireAuth);

    contactsApp.get('/contacts', async (request) => {
      const query = ListContactsQuerySchema.parse(request.query);
      const result = await listContacts(contactsApp.db, request.authUser!.organizationId, query);
      return {
        data: result.items,
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    });

    contactsApp.post('/contacts', async (request, reply) => {
      const body = CreateContactSchema.parse(request.body);
      const created = await createContact(contactsApp.db, request.authUser!.organizationId, body);
      return reply.code(201).send({ data: created });
    });

    contactsApp.post('/contacts/bulk-update', async (request) => {
      const body = BulkUpdateContactsSchema.parse(request.body);
      const result = await bulkUpdateContacts(
        contactsApp.db,
        request.authUser!.organizationId,
        body,
      );
      return { data: result };
    });

    contactsApp.get('/contacts/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const detail = await getContactDetail(contactsApp.db, request.authUser!.organizationId, id);
      return { data: detail };
    });

    contactsApp.patch('/contacts/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateContactSchema.parse(request.body);
      const updated = await updateContact(
        contactsApp.db,
        request.authUser!.organizationId,
        id,
        body,
      );
      return { data: updated };
    });

    contactsApp.delete(
      '/contacts/:id',
      { preHandler: [requireRole('admin', 'leader')] },
      async (request) => {
        const { id } = IdParamSchema.parse(request.params);
        const deleted = await deleteContact(contactsApp.db, request.authUser!, id, request.ip);
        return { data: deleted };
      },
    );

    contactsApp.post('/contacts/:id/convert-to-patient', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = ConvertToPatientSchema.parse(request.body ?? {});
      const converted = await convertContactToPatient(
        contactsApp.db,
        request.authUser!.organizationId,
        id,
        body,
      );
      return { data: converted };
    });

    contactsApp.post('/contacts/:id/notes', async (request, reply) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = CreateClinicNoteSchema.parse(request.body);
      const note = await addContactNote(contactsApp.db, request.authUser!, id, body);
      return reply.code(201).send({ data: note });
    });

    contactsApp.post('/contacts/:id/packages', async (request, reply) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = CreateClinicPackageSchema.parse(request.body);
      const pkg = await createContactPackage(
        contactsApp.db,
        request.authUser!.organizationId,
        id,
        body,
      );
      return reply.code(201).send({ data: pkg });
    });

    contactsApp.post('/packages/:id/use', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UsePackageSessionSchema.parse(request.body ?? {});
      const pkg = await usePackageSessions(contactsApp.db, request.authUser!, id, body);
      return { data: pkg };
    });

    contactsApp.get('/contact-lists', async (request) => {
      const query = PaginationQuerySchema.parse(request.query);
      const result = await listContactLists(
        contactsApp.db,
        request.authUser!.organizationId,
        query,
      );
      return {
        data: result.items,
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    });

    contactsApp.post('/contact-lists', async (request, reply) => {
      const body = CreateContactListSchema.parse(request.body);
      const created = await createContactList(contactsApp.db, request.authUser!, body);
      return reply.code(201).send({ data: created });
    });

    contactsApp.get('/contact-lists/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const detail = await getContactListDetail(
        contactsApp.db,
        request.authUser!.organizationId,
        id,
      );
      return { data: detail };
    });

    contactsApp.delete('/contact-lists/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const deleted = await deleteContactList(contactsApp.db, request.authUser!.organizationId, id);
      return { data: deleted };
    });

    contactsApp.post('/contact-lists/:id/items', async (request, reply) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = AddContactListItemsSchema.parse(request.body);
      const result = await addContactsToList(
        contactsApp.db,
        request.authUser!.organizationId,
        id,
        body,
      );
      return reply.code(201).send({ data: result });
    });

    contactsApp.delete('/contact-lists/:id/items/:contactId', async (request) => {
      const { id, contactId } = ContactListItemParamSchema.parse(request.params);
      const result = await removeContactFromList(
        contactsApp.db,
        request.authUser!.organizationId,
        id,
        contactId,
      );
      return { data: result };
    });
  });
}
