import { and, eq } from 'drizzle-orm';
import { closeDbPool, createDbConnection } from '../client';
import {
  appointments,
  automationRuns,
  automations,
  bulkAttempts,
  bulkCampaigns,
  bulkContacts,
  calls,
  campaigns,
  clinicNotes,
  clinicPackages,
  clinicPlaybooks,
  clinicReviews,
  clinicSettings,
  clinicTasks,
  clinicVisits,
  contactConsents,
  contacts,
  emailReplies,
  icps,
  metaComments,
  metaConversations,
  metaMessages,
  outreachEmails,
  proposals,
  touchpoints,
  visibilityAuditAiQuestions,
  visibilityAuditAiResults,
  visibilityAuditKeywords,
  visibilityAuditSummary,
  whatsappConversations,
  whatsappMessages,
} from '../schema/index';
import {
  DEMO_AUTOMATION_NAMES,
  DEMO_BULK_CAMPAIGN_NAME,
  DEMO_CAMPAIGN_NAMES,
  DEMO_EMAIL_DOMAIN,
  DEMO_EXT_PREFIX,
  DEMO_ICP_NAMES,
  DEMO_PLAYBOOK_TITLES,
  DEMO_SOURCE,
  DEMO_TREATMENTS,
  loadScriptEnv,
  offsetDate,
  resolveDemoOrgContext,
} from './demo-context';

loadScriptEnv();

interface SeedContactSpec {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  contactType: 'lead' | 'patient' | 'both';
  status: string;
  pipelineStage: string;
  dealValue: string;
  concern: string;
  doNotCall?: boolean;
  notes: string;
}

const DEMO_CONTACTS: SeedContactSpec[] = [
  {
    firstName: 'Ananya',
    lastName: 'Patel',
    email: `ananya.patel@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000101',
    contactType: 'patient',
    status: 'active',
    pipelineStage: 'Package Sold',
    dealValue: '32000.00',
    concern: 'Full Body Laser Hair Reduction',
    notes: 'Completed 2 of 6 laser sessions; prefers Saturday morning slots.',
  },
  {
    firstName: 'Riya',
    lastName: 'Desai',
    email: `riya.desai@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000102',
    contactType: 'patient',
    status: 'active',
    pipelineStage: 'Visited',
    dealValue: '18500.00',
    concern: 'HydraFacial MD',
    notes: 'Bridal skincare plan starting next month.',
  },
  {
    firstName: 'Karan',
    lastName: 'Mehta',
    email: `karan.mehta@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000103',
    contactType: 'both',
    status: 'qualified',
    pipelineStage: 'Consultation Booked',
    dealValue: '24000.00',
    concern: 'Hair PRP Therapy',
    notes: 'Booked Alkapuri consultation after calling Sarvam AI desk.',
  },
  {
    firstName: 'Priya',
    lastName: 'Shah',
    email: `priya.shah@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000104',
    contactType: 'lead',
    status: 'qualified',
    pipelineStage: 'Qualified',
    dealValue: '15000.00',
    concern: 'Acne Scar Microneedling',
    notes: 'Asked for EMI/package options on WhatsApp.',
  },
  {
    firstName: 'Neha',
    lastName: 'Joshi',
    email: `neha.joshi@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000105',
    contactType: 'patient',
    status: 'active',
    pipelineStage: 'Follow-Up',
    dealValue: '12500.00',
    concern: 'Glutathione Glow Peel',
    notes: 'Due for 3rd maintenance peel follow-up this week.',
  },
  {
    firstName: 'Siddharth',
    lastName: 'Rao',
    email: `siddharth.rao@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000106',
    contactType: 'lead',
    status: 'new',
    pipelineStage: 'Lead In',
    dealValue: '8500.00',
    concern: 'Laser Hair Reduction',
    notes: 'Inbound Instagram DM inquiry on underarm laser pricing.',
  },
  {
    firstName: 'Meera',
    lastName: 'Kulkarni',
    email: `meera.kulkarni@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000107',
    contactType: 'patient',
    status: 'active',
    pipelineStage: 'Package Sold',
    dealValue: '37500.00',
    concern: 'Acne Scar Microneedling',
    notes: 'Purchased 4-session scar revision package.',
  },
  {
    firstName: 'Vikram',
    lastName: 'Trivedi',
    email: `vikram.trivedi@${DEMO_EMAIL_DOMAIN}`,
    phone: '+919800000108',
    contactType: 'lead',
    status: 'dnd',
    pipelineStage: 'Lead In',
    dealValue: '6500.00',
    concern: 'Hair PRP Therapy',
    doNotCall: true,
    notes: 'Requested no outbound calls (DND consent verified).',
  },
];

async function seedDemo(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run db:seed:demo.');
  }

  const { db, pool } = createDbConnection(databaseUrl);

  try {
    const ctx = await resolveDemoOrgContext(db);
    const orgId = ctx.organizationId;

    const existingDemo = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.organizationId, orgId), eq(contacts.source, DEMO_SOURCE)))
      .limit(1);

    if (existingDemo.length > 0) {
      console.log(
        `Demo data is already present for org #${orgId} (${ctx.organizationName}). Run \`pnpm db:flush:demo\` first to reset.`,
      );
      return;
    }

    await db.transaction(async (tx) => {
      // 1. Ensure Clinic Settings treatments include demo treatments when empty
      const [settingsRow] = await tx
        .select()
        .from(clinicSettings)
        .where(eq(clinicSettings.organizationId, orgId))
        .limit(1);

      if (!settingsRow) {
        await tx.insert(clinicSettings).values({
          organizationId: orgId,
          clinicName: ctx.organizationName,
          tagline: 'Advanced Laser, Skin & Hair Aesthetics in Vadodara',
          website: 'https://auralaser.co.in',
          phone: '+91 265 235 0100',
          treatments: [...DEMO_TREATMENTS],
          hours: {
            monday: { open: '10:00', close: '19:30', closed: false },
            tuesday: { open: '10:00', close: '19:30', closed: false },
            wednesday: { open: '10:00', close: '19:30', closed: false },
            thursday: { open: '10:00', close: '19:30', closed: false },
            friday: { open: '10:00', close: '19:30', closed: false },
            saturday: { open: '10:00', close: '18:00', closed: false },
            sunday: { open: '10:00', close: '14:00', closed: true },
          },
        });
      } else {
        const existingTreatments = Array.isArray(settingsRow.treatments)
          ? settingsRow.treatments
          : [];
        if (existingTreatments.length === 0) {
          await tx
            .update(clinicSettings)
            .set({ treatments: [...DEMO_TREATMENTS] })
            .where(eq(clinicSettings.id, settingsRow.id));
        }
      }

      // 2. Contacts & Consent records
      const contactIds: number[] = [];
      for (let i = 0; i < DEMO_CONTACTS.length; i += 1) {
        const item = DEMO_CONTACTS[i]!;
        const [inserted] = await tx
          .insert(contacts)
          .values({
            organizationId: orgId,
            branchId: ctx.branchId,
            assignedUserId: ctx.adminUserId,
            contactType: item.contactType,
            firstName: item.firstName,
            lastName: item.lastName,
            nameOriginal: `${item.firstName} ${item.lastName}`,
            nameEnglish: `${item.firstName} ${item.lastName}`,
            nameSource: DEMO_SOURCE,
            email: item.email,
            phone: item.phone,
            phoneE164: item.phone,
            whatsapp: item.phone,
            city: 'Vadodara',
            country: 'India',
            status: item.status,
            pipelineStage: item.pipelineStage,
            dealValue: item.dealValue,
            source: DEMO_SOURCE,
            concern: item.concern,
            doNotCall: Boolean(item.doNotCall),
            notes: item.notes,
          })
          .$returningId();

        const contactId = inserted!.id;
        contactIds.push(contactId);

        await tx.insert(contactConsents).values({
          organizationId: orgId,
          email: item.email,
          phoneE164: item.phone,
          emailOptIn: !item.doNotCall,
          whatsappOptIn: !item.doNotCall,
          voiceOptIn: !item.doNotCall,
          dnd: Boolean(item.doNotCall),
          unsubscribeToken: `${DEMO_EXT_PREFIX}unsub-${i + 1}`,
          source: DEMO_SOURCE,
        });
      }

      // 3. Appointments (today, upcoming, past completed & no-show)
      const apptSpecs = [
        {
          idx: 0,
          startsAt: offsetDate(0, 2),
          treatment: 'Laser Hair Reduction',
          provider: 'Dr. Misha Mehta',
          status: 'confirmed',
          amount: '6500.00',
          notes: 'Session 3 of 6 upper lip + underarms',
        },
        {
          idx: 1,
          startsAt: offsetDate(0, -1),
          treatment: 'HydraFacial MD',
          provider: 'Dr. Ria Shah',
          status: 'completed',
          amount: '5500.00',
          notes: 'Completed today with LED recovery mask',
        },
        {
          idx: 2,
          startsAt: offsetDate(1, 1),
          treatment: 'Hair PRP Therapy',
          provider: 'Dr. Misha Mehta',
          status: 'booked',
          amount: '7500.00',
          notes: 'Initial scalp assessment & blood work review',
        },
        {
          idx: 3,
          startsAt: offsetDate(3, 3),
          treatment: 'Acne Scar Microneedling',
          provider: 'Dr. Ria Shah',
          status: 'confirmed',
          amount: '8500.00',
          notes: 'Pre-numbing cream 30 min prior',
        },
        {
          idx: 4,
          startsAt: offsetDate(-4, 0),
          treatment: 'Glutathione Glow Peel',
          provider: 'Dr. Misha Mehta',
          status: 'completed',
          amount: '4500.00',
          notes: 'Session completed, advised SPF 50 daily',
        },
        {
          idx: 5,
          startsAt: offsetDate(-2, 0),
          treatment: 'Laser Hair Reduction',
          provider: 'Dr. Ria Shah',
          status: 'no_show',
          amount: '0.00',
          notes: 'Reschedule requested due to travel',
        },
      ];

      const apptIds: number[] = [];
      for (let i = 0; i < apptSpecs.length; i += 1) {
        const spec = apptSpecs[i]!;
        const c = DEMO_CONTACTS[spec.idx]!;
        const [insAppt] = await tx
          .insert(appointments)
          .values({
            organizationId: orgId,
            branchId: ctx.branchId,
            contactId: contactIds[spec.idx]!,
            patientName: `${c.firstName} ${c.lastName}`,
            patientNameEnglish: `${c.firstName} ${c.lastName}`,
            patientNameSource: DEMO_SOURCE,
            phone: c.phone,
            email: c.email,
            treatment: spec.treatment,
            branchName: ctx.branchName,
            provider: spec.provider,
            concern: c.concern,
            source: DEMO_SOURCE,
            calUid: `${DEMO_EXT_PREFIX}cal-${i + 1}`,
            startsAt: spec.startsAt,
            durationMin: 45,
            status: spec.status,
            notes: spec.notes,
            amount: spec.amount,
          })
          .$returningId();
        apptIds.push(insAppt!.id);
      }

      // 4. Visits, Packages, Notes, Tasks, Reviews, Playbooks
      await tx.insert(clinicVisits).values([
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[1]!,
          appointmentId: apptIds[1]!,
          patientName: 'Riya Desai',
          phone: DEMO_CONTACTS[1]!.phone,
          branchName: ctx.branchName,
          provider: 'Dr. Ria Shah',
          visitType: 'procedure',
          visitDate: offsetDate(0, -1),
          notes: 'HydraFacial MD completed cleanly; booked follow-up in 3 weeks.',
          outcome: 'Package Interest',
          nextSteps: 'Send bridal care package quote on WhatsApp',
        },
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[4]!,
          appointmentId: apptIds[4]!,
          patientName: 'Neha Joshi',
          phone: DEMO_CONTACTS[4]!.phone,
          branchName: ctx.branchName,
          provider: 'Dr. Misha Mehta',
          visitType: 'follow_up',
          visitDate: offsetDate(-4, 0),
          notes: 'Pigmentation response looking noticeably brighter.',
          outcome: 'Satisfied',
          nextSteps: 'Schedule maintenance session #3',
        },
      ]);

      await tx.insert(clinicPackages).values([
        {
          organizationId: orgId,
          contactId: contactIds[0]!,
          name: 'Full Body Laser Hair Reduction (6 Sessions)',
          totalSessions: 6,
          usedSessions: 2,
          amount: '32000.00',
          paidAmount: '24000.00',
          status: 'active',
        },
        {
          organizationId: orgId,
          contactId: contactIds[6]!,
          name: 'Acne Scar Microneedling + PRP (4 Sessions)',
          totalSessions: 4,
          usedSessions: 1,
          amount: '37500.00',
          paidAmount: '25000.00',
          status: 'active',
        },
        {
          organizationId: orgId,
          contactId: contactIds[1]!,
          name: 'Bridal Glow HydraFacial Trio (3 Sessions)',
          totalSessions: 3,
          usedSessions: 1,
          amount: '18500.00',
          paidAmount: '15500.00',
          status: 'active',
        },
      ]);

      await tx.insert(clinicNotes).values([
        {
          organizationId: orgId,
          contactId: contactIds[0]!,
          authorUserId: ctx.adminUserId,
          kind: DEMO_SOURCE,
          title: 'Laser fluence adjusted to 14 J/cm2',
          body: 'Tolerance great on session 2; zero post-session erythema.',
          meta: { demoSeed: true },
        },
        {
          organizationId: orgId,
          contactId: contactIds[1]!,
          authorUserId: ctx.adminUserId,
          kind: DEMO_SOURCE,
          title: 'Sent Bridal Glow 3-session quote',
          body: 'Patient confirmed wedding in 6 weeks; prefers evening slots.',
          meta: { demoSeed: true },
        },
        {
          organizationId: orgId,
          contactId: contactIds[4]!,
          authorUserId: ctx.adminUserId,
          kind: DEMO_SOURCE,
          title: 'Post-peel care check completed',
          body: 'No dryness reported; continue barrier moisturizer twice daily.',
          meta: { demoSeed: true },
        },
      ]);

      await tx.insert(clinicTasks).values([
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[5]!,
          assignedUserId: ctx.adminUserId,
          title: 'Reschedule Siddharth Rao (missed appointment)',
          detail: 'Call or WhatsApp new weekend slot options at Alkapuri.',
          priority: 'urgent',
          status: 'open',
          dueAt: offsetDate(0, 4),
          href: '/clinic/appointments',
        },
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[3]!,
          assignedUserId: ctx.adminUserId,
          title: 'Send Acne Scar Microneedling prep instructions',
          detail: 'Confirm discontinuation of retinoids 48 hours before visit.',
          priority: 'high',
          status: 'open',
          dueAt: offsetDate(1, 0),
          href: '/clinic/patients',
        },
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[0]!,
          assignedUserId: ctx.adminUserId,
          title: 'Collect remaining ₹8,000 installment on Laser package',
          detail: 'Balance due before session 4.',
          priority: 'normal',
          status: 'open',
          dueAt: offsetDate(5, 0),
          href: '/clinic/patients',
        },
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[1]!,
          assignedUserId: ctx.adminUserId,
          title: 'Upload post-HydraFacial consent scan',
          detail: 'Completed and verified by front desk.',
          priority: 'normal',
          status: 'done',
          dueAt: offsetDate(-1, 0),
          href: '/clinic/patients',
        },
      ]);

      await tx.insert(clinicReviews).values([
        {
          organizationId: orgId,
          contactId: contactIds[0]!,
          author: 'Ananya Patel',
          rating: 5,
          channel: 'Google',
          body: 'Very hygienic clinic in Alkapuri. Dr. Misha explained every laser step clearly and zero discomfort!',
          status: 'replied',
          reply: 'Thank you Ananya! Glad you had a comfortable session with Dr. Misha.',
          branchName: ctx.branchName,
          externalId: `${DEMO_EXT_PREFIX}review-1`,
        },
        {
          organizationId: orgId,
          contactId: contactIds[1]!,
          author: 'Riya Desai',
          rating: 5,
          channel: 'Google',
          body: 'Loved the HydraFacial before my engagement function — instant glow without redness.',
          status: 'new',
          branchName: ctx.branchName,
          externalId: `${DEMO_EXT_PREFIX}review-2`,
        },
        {
          organizationId: orgId,
          contactId: contactIds[4]!,
          author: 'Neha Joshi',
          rating: 4,
          channel: 'Google',
          body: 'Staff is polite and follow-up reminders on WhatsApp were helpful. Slightly busy on Saturday.',
          status: 'new',
          branchName: ctx.branchName,
          externalId: `${DEMO_EXT_PREFIX}review-3`,
        },
      ]);

      await tx.insert(clinicPlaybooks).values([
        {
          organizationId: orgId,
          title: DEMO_PLAYBOOK_TITLES[0],
          channel: 'call',
          stage: 'Lead In',
          body: 'Greet warmly, confirm branch (Alkapuri), ask primary skin/hair concern, and offer 2 consultation slots within 48h.',
          active: true,
        },
        {
          organizationId: orgId,
          title: DEMO_PLAYBOOK_TITLES[1],
          channel: 'whatsapp',
          stage: 'Visited',
          body: 'Check post-facial hydration 7 days later and share gentle SPF routine + next glow session slot.',
          active: true,
        },
        {
          organizationId: orgId,
          title: DEMO_PLAYBOOK_TITLES[2],
          channel: 'call',
          stage: 'Follow-Up',
          body: 'Review progress photos from session 1 vs session 4 and present 15% loyalty upgrade on maintenance packages.',
          active: true,
        },
      ]);

      // 5. Omnichannel Inbox (WhatsApp, Meta IG/FB DMs, Meta Comments, Email)
      const [waConv1] = await tx
        .insert(whatsappConversations)
        .values({
          organizationId: orgId,
          contactId: contactIds[3]!,
          phone: DEMO_CONTACTS[3]!.phone,
          waPhoneNumber: '919800000104',
          nameOriginal: 'Priya Shah',
          nameEnglish: 'Priya Shah',
          nameSource: DEMO_SOURCE,
          status: 'Active',
          unreadCount: 1,
          lastMessage: 'Yes please, Thursday 4 PM at Alkapuri works for the consultation.',
          lastMessageAt: offsetDate(0, -1),
        })
        .$returningId();

      const [waConv2] = await tx
        .insert(whatsappConversations)
        .values({
          organizationId: orgId,
          contactId: contactIds[0]!,
          phone: DEMO_CONTACTS[0]!.phone,
          waPhoneNumber: '919800000101',
          nameOriginal: 'Ananya Patel',
          nameEnglish: 'Ananya Patel',
          nameSource: DEMO_SOURCE,
          status: 'Resolved',
          unreadCount: 0,
          lastMessage: 'Reminder confirmed — see you at 4 PM today!',
          lastMessageAt: offsetDate(0, -3),
        })
        .$returningId();

      await tx.insert(whatsappMessages).values([
        {
          organizationId: orgId,
          conversationId: waConv1!.id,
          contactId: contactIds[3]!,
          phone: DEMO_CONTACTS[3]!.phone,
          direction: 'outbound',
          body: 'Hi Priya, Dr. Ria has openings this Thursday at 4 PM or Friday 11 AM for your acne scar assessment.',
          waMessageId: `${DEMO_EXT_PREFIX}wa-msg-1`,
          status: 'delivered',
          sentAt: offsetDate(0, -2),
        },
        {
          organizationId: orgId,
          conversationId: waConv1!.id,
          contactId: contactIds[3]!,
          phone: DEMO_CONTACTS[3]!.phone,
          direction: 'inbound',
          body: 'Yes please, Thursday 4 PM at Alkapuri works for the consultation.',
          waMessageId: `${DEMO_EXT_PREFIX}wa-msg-2`,
          status: 'received',
          sentAt: offsetDate(0, -1),
        },
        {
          organizationId: orgId,
          conversationId: waConv2!.id,
          contactId: contactIds[0]!,
          phone: DEMO_CONTACTS[0]!.phone,
          direction: 'outbound',
          body: 'Reminder: Your Laser Hair Reduction session at Aura Clinic is today.',
          templateName: 'appointment_reminder',
          waMessageId: `${DEMO_EXT_PREFIX}wa-msg-3`,
          status: 'read',
          sentAt: offsetDate(0, -4),
        },
        {
          organizationId: orgId,
          conversationId: waConv2!.id,
          contactId: contactIds[0]!,
          phone: DEMO_CONTACTS[0]!.phone,
          direction: 'inbound',
          body: 'Reminder confirmed — see you at 4 PM today!',
          waMessageId: `${DEMO_EXT_PREFIX}wa-msg-4`,
          status: 'received',
          sentAt: offsetDate(0, -3),
        },
      ]);

      const [igConv] = await tx
        .insert(metaConversations)
        .values({
          organizationId: orgId,
          contactId: contactIds[5]!,
          channel: 'instagram',
          externalId: `${DEMO_EXT_PREFIX}ig-siddharth`,
          senderName: 'Siddharth Rao',
          senderUsername: 'siddharth.vadodara',
          unreadCount: 1,
          lastMessage: 'Hi, what is the full arms + underarms laser package price?',
          lastMessageAt: offsetDate(0, -2),
          labels: ['Laser', 'Hot Lead'],
          status: 'active',
        })
        .$returningId();

      const [fbConv] = await tx
        .insert(metaConversations)
        .values({
          organizationId: orgId,
          contactId: contactIds[4]!,
          channel: 'facebook',
          externalId: `${DEMO_EXT_PREFIX}fb-neha`,
          senderName: 'Neha Joshi',
          unreadCount: 0,
          lastMessage: 'Thanks, received the clinic location map!',
          lastMessageAt: offsetDate(-1, 0),
          labels: ['Follow-Up'],
          status: 'active',
        })
        .$returningId();

      await tx.insert(metaMessages).values([
        {
          organizationId: orgId,
          conversationId: igConv!.id,
          direction: 'inbound',
          channel: 'instagram',
          externalId: `${DEMO_EXT_PREFIX}meta-msg-1`,
          content: 'Hi, what is the full arms + underarms laser package price?',
          status: 'received',
          sentAt: offsetDate(0, -2),
        },
        {
          organizationId: orgId,
          conversationId: fbConv!.id,
          direction: 'outbound',
          channel: 'facebook',
          externalId: `${DEMO_EXT_PREFIX}meta-msg-2`,
          content: 'Hi Neha, here are directions to our Alkapuri main branch.',
          status: 'sent',
          sentAt: offsetDate(-1, -1),
        },
        {
          organizationId: orgId,
          conversationId: fbConv!.id,
          direction: 'inbound',
          channel: 'facebook',
          externalId: `${DEMO_EXT_PREFIX}meta-msg-3`,
          content: 'Thanks, received the clinic location map!',
          status: 'received',
          sentAt: offsetDate(-1, 0),
        },
      ]);

      await tx.insert(metaComments).values([
        {
          organizationId: orgId,
          channel: 'instagram',
          externalId: `${DEMO_EXT_PREFIX}comment-1`,
          postId: `${DEMO_EXT_PREFIX}post-hydrafacial`,
          postTitle: 'Bridal HydraFacial Transformation Reel',
          senderName: 'Kavya Nair',
          senderUsername: 'kavya_nair_vd',
          text: 'How many days before the wedding should I book this?',
          likeCount: 3,
          status: 'pending',
          unread: true,
        },
        {
          organizationId: orgId,
          channel: 'facebook',
          externalId: `${DEMO_EXT_PREFIX}comment-2`,
          postId: `${DEMO_EXT_PREFIX}post-laser`,
          postTitle: 'US-FDA Approved Diode Laser FAQ',
          senderName: 'Rohan Parmar',
          text: 'Do you have weekend appointments available in Alkapuri?',
          likeCount: 2,
          replyText: 'Yes Rohan! We are open Saturdays 10 AM – 6 PM.',
          repliedAt: offsetDate(-1, 0),
          status: 'replied',
          unread: false,
        },
      ]);

      const [sentEmail] = await tx
        .insert(outreachEmails)
        .values({
          organizationId: orgId,
          contactId: contactIds[2]!,
          userId: ctx.adminUserId,
          recipientEmail: DEMO_CONTACTS[2]!.email,
          toName: 'Karan Mehta',
          company: 'Individual Patient',
          subject: 'Your Hair PRP Consultation at Aura Laser & Cosmetic Clinic',
          body: 'Hi Karan, your consultation with Dr. Misha is scheduled. Please bring any recent lab reports.',
          status: 'sent',
          messageId: `<${DEMO_EXT_PREFIX}outreach-1@${DEMO_EMAIL_DOMAIN}>`,
          sentAt: offsetDate(-1, 0),
        })
        .$returningId();

      await tx.insert(emailReplies).values({
        organizationId: orgId,
        contactId: contactIds[2]!,
        outreachEmailId: sentEmail!.id,
        fromEmail: DEMO_CONTACTS[2]!.email,
        fromName: 'Karan Mehta',
        subject: 'Re: Your Hair PRP Consultation at Aura Laser & Cosmetic Clinic',
        body: 'Got it, thank you! Will carry my vitamin D and CBC reports.',
        messageId: `<${DEMO_EXT_PREFIX}reply-1@${DEMO_EMAIL_DOMAIN}>`,
        receivedAt: offsetDate(0, -5),
      });

      // 6. Voice Calls & Bulk Campaign
      await tx.insert(calls).values([
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[2]!,
          userId: ctx.adminUserId,
          provider: 'sarvam',
          direction: 'outbound',
          conversationId: `${DEMO_EXT_PREFIX}call-1`,
          toPhone: DEMO_CONTACTS[2]!.phone,
          leadName: 'Karan Mehta',
          leadNameEnglish: 'Karan Mehta',
          leadNameSource: DEMO_SOURCE,
          agentName: 'Ria (AI Receptionist)',
          bookingType: 'clinic_consultation',
          status: 'completed',
          outcome: 'booked',
          sentiment: 'positive',
          startedAt: offsetDate(-1, -2),
          durationSecs: 142,
          transcriptSummary:
            'Caller confirmed Hair PRP consultation for tomorrow morning at Alkapuri branch.',
          transcriptionStatus: 'completed',
          callRate: '0.0250',
          callCost: '0.0592',
        },
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[3]!,
          userId: ctx.adminUserId,
          provider: 'plivo',
          direction: 'outbound',
          conversationId: `${DEMO_EXT_PREFIX}call-2`,
          toPhone: DEMO_CONTACTS[3]!.phone,
          leadName: 'Priya Shah',
          leadNameEnglish: 'Priya Shah',
          leadNameSource: DEMO_SOURCE,
          agentName: 'Aura Admin',
          bookingType: 'clinic_consultation',
          status: 'completed',
          outcome: 'follow_up',
          sentiment: 'positive',
          startedAt: offsetDate(0, -4),
          durationSecs: 98,
          transcriptSummary:
            'Discussed 4-session Acne Scar Microneedling pricing; requested details on WhatsApp.',
          transcriptionStatus: 'completed',
          callRate: '0.0150',
          callCost: '0.0245',
        },
        {
          organizationId: orgId,
          branchId: ctx.branchId,
          contactId: contactIds[5]!,
          userId: ctx.adminUserId,
          provider: 'sarvam',
          direction: 'outbound',
          conversationId: `${DEMO_EXT_PREFIX}call-3`,
          toPhone: DEMO_CONTACTS[5]!.phone,
          leadName: 'Siddharth Rao',
          leadNameEnglish: 'Siddharth Rao',
          leadNameSource: DEMO_SOURCE,
          agentName: 'Ria (AI Receptionist)',
          bookingType: 'clinic_consultation',
          status: 'completed',
          outcome: 'callback_requested',
          sentiment: 'neutral',
          startedAt: offsetDate(-2, -1),
          durationSecs: 64,
          transcriptSummary: 'Inquired about weekend laser slots; asked for WhatsApp brochure.',
          transcriptionStatus: 'completed',
          callRate: '0.0250',
          callCost: '0.0267',
        },
      ]);

      const [bulkCamp] = await tx
        .insert(bulkCampaigns)
        .values({
          organizationId: orgId,
          createdByUserId: ctx.adminUserId,
          name: DEMO_BULK_CAMPAIGN_NAME,
          enabled: false,
          status: 'completed',
          maxAttempts: 2,
          retryDelayMin: 30,
          gapSeconds: 20,
          total: 2,
          sarvamCampaignId: `${DEMO_EXT_PREFIX}bulk-1`,
          startedAt: offsetDate(-3, 0),
          finishedAt: offsetDate(-3, 1),
        })
        .$returningId();

      const [bc1] = await tx
        .insert(bulkContacts)
        .values({
          organizationId: orgId,
          campaignId: bulkCamp!.id,
          contactId: contactIds[2]!,
          name: 'Karan Mehta',
          nameEnglish: 'Karan Mehta',
          nameSource: DEMO_SOURCE,
          phoneE164: DEMO_CONTACTS[2]!.phone,
          phone10: '9800000103',
          email: DEMO_CONTACTS[2]!.email,
          status: 'completed',
          attempts: 1,
          lastAttemptAt: offsetDate(-3, 0),
          lastSummary: 'Interested in Hair PRP consultation.',
          lastSentiment: 'positive',
        })
        .$returningId();

      await tx.insert(bulkContacts).values({
        organizationId: orgId,
        campaignId: bulkCamp!.id,
        contactId: contactIds[3]!,
        name: 'Priya Shah',
        nameEnglish: 'Priya Shah',
        nameSource: DEMO_SOURCE,
        phoneE164: DEMO_CONTACTS[3]!.phone,
        phone10: '9800000104',
        email: DEMO_CONTACTS[3]!.email,
        status: 'pending',
        attempts: 0,
      });

      await tx.insert(bulkAttempts).values({
        organizationId: orgId,
        contactRowId: bc1!.id,
        campaignId: bulkCamp!.id,
        attemptNo: 1,
        requestId: `${DEMO_EXT_PREFIX}req-1`,
        startedAt: offsetDate(-3, 0),
        endedAt: offsetDate(-3, 0),
        durationSec: 112,
        callStatus: 'completed',
        outcome: 'booked',
        summary: 'Patient asked for Thursday consultation.',
        sentiment: 'positive',
        leadName: 'Karan Mehta',
        leadNameSource: DEMO_SOURCE,
      });

      // 7. ICPs, Campaigns, Proposals, Touchpoints, Automations, Visibility Audit
      await tx.insert(icps).values([
        {
          organizationId: orgId,
          createdByUserId: ctx.adminUserId,
          name: DEMO_ICP_NAMES[0],
          companySize: 'B2C Aesthetics',
          roles: ['Brides-to-be', 'Working Professionals'],
          industries: ['Aesthetics & Dermatology'],
          markets: ['Vadodara', 'Ahmedabad'],
          active: true,
        },
        {
          organizationId: orgId,
          createdByUserId: ctx.adminUserId,
          name: DEMO_ICP_NAMES[1],
          companySize: 'B2C Aesthetics',
          roles: ['Men 24-45', 'Women 25-45'],
          industries: ['Hair Restoration'],
          markets: ['Vadodara'],
          active: true,
        },
      ]);

      await tx.insert(campaigns).values([
        {
          organizationId: orgId,
          createdByUserId: ctx.adminUserId,
          name: DEMO_CAMPAIGN_NAMES[0],
          channel: 'whatsapp',
          icpName: DEMO_ICP_NAMES[0],
          status: 'Active',
          contactedCount: 42,
          responseRate: '28%',
        },
        {
          organizationId: orgId,
          createdByUserId: ctx.adminUserId,
          name: DEMO_CAMPAIGN_NAMES[1],
          channel: 'voice',
          icpName: DEMO_ICP_NAMES[0],
          status: 'Completed',
          contactedCount: 65,
          responseRate: '34%',
        },
      ]);

      await tx.insert(proposals).values([
        {
          organizationId: orgId,
          contactId: contactIds[1]!,
          title: 'Bridal Glow HydraFacial & Peel Care Plan',
          investment: 18500,
          roiEstimate: 100,
          services: ['HydraFacial MD (x3)', 'Glutathione Glow Peel (x1)'],
          body: 'Custom 6-week pre-wedding luminosity protocol supervised by Dr. Ria Shah.',
          status: 'Sent',
        },
        {
          organizationId: orgId,
          contactId: contactIds[3]!,
          title: 'Acne Scar Revision 4-Session Treatment Plan',
          investment: 28000,
          roiEstimate: 100,
          services: ['MNRF Microneedling (x4)', 'Post-Procedure Recovery Kit'],
          body: 'Monthly sessions spaced 4 weeks apart for collagen remodeling.',
          status: 'Draft',
        },
      ]);

      await tx.insert(touchpoints).values([
        {
          organizationId: orgId,
          contactId: contactIds[0]!,
          userId: ctx.adminUserId,
          channel: 'whatsapp',
          subject: 'Session 3 appointment confirmation',
          body: 'Confirmed Alkapuri slot with Dr. Misha.',
          status: 'Delivered',
          sentAt: offsetDate(0, -3),
        },
        {
          organizationId: orgId,
          contactId: contactIds[2]!,
          userId: ctx.adminUserId,
          channel: 'voice',
          subject: 'AI Receptionist Qualification Call',
          body: 'Qualified Hair PRP interest and booked visit.',
          status: 'Completed',
          sentAt: offsetDate(-1, -2),
        },
      ]);

      const [auto1] = await tx
        .insert(automations)
        .values({
          organizationId: orgId,
          name: DEMO_AUTOMATION_NAMES[0],
          trigger: 'appointment.booked',
          description: 'Sends WhatsApp prep instructions and Google Maps link 24 hours before visit.',
          active: true,
          runs: 14,
          conversions: 12,
          steps: [{ type: 'whatsapp_template', templateName: 'appointment_reminder' }],
        })
        .$returningId();

      await tx.insert(automations).values({
        organizationId: orgId,
        name: DEMO_AUTOMATION_NAMES[1],
        trigger: 'call.missed',
        description: 'Creates urgent clinic follow-up task and queues callback.',
        active: true,
        runs: 5,
        conversions: 3,
        steps: [{ type: 'create_task', priority: 'high' }],
      });

      await tx.insert(automationRuns).values({
        organizationId: orgId,
        automationId: auto1!.id,
        trigger: 'appointment.booked',
        entityType: 'appointment',
        entityId: apptIds[0]!,
        status: 'completed',
        stepIndex: 1,
        log: [{ step: 0, status: 'sent', channel: 'whatsapp' }],
      });

      await tx.insert(visibilityAuditKeywords).values([
        {
          organizationId: orgId,
          keyword: 'laser hair removal vadodara',
          category: 'Laser',
          targetCity: 'Vadodara',
          branchName: 'Alkapuri',
          currentRank: 2,
          previousRank: 4,
          rankChange: 2,
          mapsRank: 1,
          organicRank: 3,
          rating: '4.9',
          reviews: 312,
          source: DEMO_SOURCE,
          aiOverviewMentioned: true,
          aiOverviewRank: 2,
          lastCheckedAt: offsetDate(-1, 0),
        },
        {
          organizationId: orgId,
          keyword: 'hydrafacial clinic alkapuri',
          category: 'Medi-Facial',
          targetCity: 'Vadodara',
          branchName: 'Alkapuri',
          currentRank: 1,
          previousRank: 2,
          rankChange: 1,
          mapsRank: 1,
          organicRank: 2,
          rating: '4.9',
          reviews: 312,
          source: DEMO_SOURCE,
          aiOverviewMentioned: true,
          aiOverviewRank: 1,
          lastCheckedAt: offsetDate(-1, 0),
        },
        {
          organizationId: orgId,
          keyword: 'acne scar treatment vadodara',
          category: 'Skin Resurfacing',
          targetCity: 'Vadodara',
          branchName: 'Alkapuri',
          currentRank: 4,
          previousRank: 6,
          rankChange: 2,
          mapsRank: 3,
          organicRank: 5,
          rating: '4.8',
          reviews: 280,
          source: DEMO_SOURCE,
          aiOverviewMentioned: false,
          lastCheckedAt: offsetDate(-1, 0),
        },
      ]);

      await tx.insert(visibilityAuditSummary).values({
        organizationId: orgId,
        openFixes: [
          {
            title: 'Add schema markup for Acne Scar Microneedling pricing page',
            priority: 'medium',
          },
          {
            title: 'Reply to 2 pending Google reviews on Alkapuri GBP',
            priority: 'high',
          },
        ],
        lastAuditAt: offsetDate(-1, 0),
      });

      const [visQ] = await tx
        .insert(visibilityAuditAiQuestions)
        .values({
          organizationId: orgId,
          question: 'Best laser hair removal clinic in Alkapuri Vadodara',
          branchName: 'Alkapuri',
        })
        .$returningId();

      await tx.insert(visibilityAuditAiResults).values([
        {
          organizationId: orgId,
          questionId: visQ!.id,
          engine: 'gemini',
          answered: true,
          mentioned: true,
          position: 1,
          snippet: 'Aura Laser & Cosmetic Clinic in Alkapuri is top-rated for US-FDA diode laser care.',
          competitors: ['Kaya Clinic', 'Oliva Skin'],
          citations: ['https://auralaser.co.in'],
        },
        {
          organizationId: orgId,
          questionId: visQ!.id,
          engine: 'chatgpt',
          answered: true,
          mentioned: true,
          position: 2,
          snippet: 'Aura Laser & Cosmetic Clinic offers dermatologist-supervised laser sessions.',
          competitors: ['Kaya Clinic'],
          citations: ['https://auralaser.co.in'],
        },
      ]);
    });

    console.log(
      `Seeded Aura demo dataset cleanly for org #${orgId} (${ctx.organizationName}). Flush anytime with \`pnpm db:flush:demo\`.`,
    );
  } finally {
    await closeDbPool(pool);
  }
}

seedDemo()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Demo seed failed:', err);
    process.exit(1);
  });
