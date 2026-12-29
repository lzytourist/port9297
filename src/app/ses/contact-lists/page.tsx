"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { refreshSes, sesCrumbs } from "@/components/ses";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  contactListFormError,
  isValidEmailAddress,
  type ContactItem,
  type ContactListItem,
  type ContactTopicDef,
} from "@/lib/ses";

interface ListContactsResponse {
  list: ContactListItem;
  contacts: ContactItem[];
}

export default function SesContactListsPage() {
  useBreadcrumbs(sesCrumbs({ text: "Contact lists", href: "/ses/contact-lists" }));
  const run = useAction();

  const { data: lists = [], isLoading, mutate: mutateLists } = useApi<ContactListItem[]>("/api/ses/contact-lists");
  const [selectedList, setSelectedList] = useState<ContactListItem[]>([]);
  const activeList = selectedList[0];

  const { data: contactsData, isLoading: loadingContacts, mutate: mutateContacts } = useApi<ListContactsResponse>(
    activeList ? `/api/ses/contact-lists?list=${encodeURIComponent(activeList.name)}` : null,
  );

  const [selectedContact, setSelectedContact] = useState<ContactItem[]>([]);
  const activeContact = selectedContact[0];

  // Create contact list modal state
  const [createListOpen, setCreateListOpen] = useState(false);
  const [listName, setListName] = useState("");
  const [listDesc, setListDesc] = useState("");
  const [topics, setTopics] = useState<ContactTopicDef[]>([]);

  // Add contact modal state
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [contactEmail, setContactEmail] = useState("");
  const [unsubscribeAll, setUnsubscribeAll] = useState(false);
  const [topicPrefs, setTopicPrefs] = useState<{ topicName: string; subscriptionStatus: "OPT_IN" | "OPT_OUT" }[]>([]);

  const [confirmDeleteList, setConfirmDeleteList] = useState(false);
  const [confirmDeleteContact, setConfirmDeleteContact] = useState(false);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(lists, {
    filtering: {
      filteringFunction: (l, q) =>
        l.name.toLowerCase().includes(q.toLowerCase()) ||
        (l.description ?? "").toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 15 },
  });

  const openCreateList = () => {
    setListName("");
    setListDesc("");
    setTopics([{ topicName: "newsletter", displayName: "Product newsletter", defaultSubscriptionStatus: "OPT_IN" }]);
    setCreateListOpen(true);
  };

  const openAddContact = () => {
    if (!activeList) return;
    setContactEmail("");
    setUnsubscribeAll(false);
    setTopicPrefs(
      (contactsData?.list.topics ?? activeList.topics).map((t) => ({
        topicName: t.topicName,
        subscriptionStatus: t.defaultSubscriptionStatus,
      })),
    );
    setAddContactOpen(true);
  };

  const contactProblem = !contactEmail.trim()
    ? "Enter a contact email address."
    : !isValidEmailAddress(contactEmail)
      ? `"${contactEmail.trim()}" is not a valid email address.`
      : null;

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selectedList}
        onSelectionChange={({ detail }) => {
          setSelectedList(detail.selectedItems);
          setSelectedContact([]);
        }}
        trackBy="name"
        header={
          <Header
            variant="h1"
            counter={`(${lists.length})`}
            description="Manage subscriber contact lists, opt-in topics, and individual contact preferences."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutateLists()} />
                <Button disabled={!activeList} onClick={() => setConfirmDeleteList(true)}>
                  Delete list
                </Button>
                <Button variant="primary" onClick={openCreateList}>
                  Create contact list
                </Button>
              </SpaceBetween>
            }
          >
            Contact lists
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find contact lists"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No contact lists</b>
            <Box variant="p" color="text-body-secondary">
              Create a contact list to store subscribers and topic opt-in/opt-out preferences.
            </Box>
            <Button onClick={openCreateList}>Create contact list</Button>
          </Box>
        }
        columnDefinitions={[
          { id: "name", header: "Contact list name", cell: (l) => <b>{l.name}</b> },
          { id: "description", header: "Description", cell: (l) => l.description || "-" },
          {
            id: "topics",
            header: "Topics",
            cell: (l) => (l.topics.length ? l.topics.map((t) => t.topicName).join(", ") : "None"),
          },
          {
            id: "updated",
            header: "Last updated",
            cell: (l) => (l.lastUpdatedAt ? formatDate(l.lastUpdatedAt) : "-"),
          },
        ]}
      />

      {activeList && (
        <Table
          loading={loadingContacts}
          items={contactsData?.contacts ?? []}
          selectionType="single"
          selectedItems={selectedContact}
          onSelectionChange={({ detail }) => setSelectedContact(detail.selectedItems)}
          trackBy="emailAddress"
          header={
            <Header
              variant="h2"
              counter={`(${contactsData?.contacts.length ?? 0})`}
              description={`Contacts subscribed to ${activeList.name}.`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button iconName="refresh" ariaLabel="Refresh contacts" onClick={() => void mutateContacts()} />
                  <Button disabled={!activeContact} onClick={() => setConfirmDeleteContact(true)}>
                    Delete contact
                  </Button>
                  <Button variant="primary" onClick={openAddContact}>
                    Add contact
                  </Button>
                </SpaceBetween>
              }
            >
              Contacts in {activeList.name}
            </Header>
          }
          empty={
            <Box textAlign="center" color="inherit" padding="m">
              <b>No contacts in {activeList.name}</b>
              <Box variant="p" color="text-body-secondary">
                Add subscriber email addresses and configure their topic preferences.
              </Box>
              <Button onClick={openAddContact}>Add contact</Button>
            </Box>
          }
          columnDefinitions={[
            { id: "email", header: "Email address", cell: (c) => <b>{c.emailAddress}</b> },
            {
              id: "status",
              header: "Subscription",
              cell: (c) => (
                <StatusIndicator type={c.unsubscribeAll ? "stopped" : "success"}>
                  {c.unsubscribeAll ? "Unsubscribed from all" : "Subscribed"}
                </StatusIndicator>
              ),
            },
            {
              id: "prefs",
              header: "Topic preferences",
              cell: (c) =>
                c.topicPreferences.length
                  ? c.topicPreferences.map((p) => `${p.topicName}: ${p.subscriptionStatus}`).join(", ")
                  : "-",
            },
            {
              id: "updated",
              header: "Last updated",
              cell: (c) => (c.lastUpdatedAt ? formatDate(c.lastUpdatedAt) : "-"),
            },
          ]}
        />
      )}

      {createListOpen && (
        <FormModal
          title="Create contact list"
          submitLabel="Create contact list"
          size="large"
          problem={contactListFormError({ name: listName })}
          onDismiss={() => setCreateListOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/ses/contact-lists", {
                  method: "POST",
                  body: JSON.stringify({
                    kind: "create-list",
                    name: listName,
                    description: listDesc,
                    topics,
                  }),
                }),
              `Created contact list ${listName.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreateListOpen(false);
              refreshSes();
              void mutateLists();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Contact list name">
              <Input value={listName} placeholder="product-updates" onChange={({ detail }) => setListName(detail.value)} />
            </FormField>
            <FormField label="Description - optional">
              <Input
                value={listDesc}
                placeholder="Subscribers for weekly release notes"
                onChange={({ detail }) => setListDesc(detail.value)}
              />
            </FormField>
            <FormField label="Topics - optional" description="Subscription topics members can opt in or out of.">
              <AttributeEditor
                items={topics}
                addButtonText="Add topic"
                removeButtonText="Remove"
                onAddButtonClick={() =>
                  setTopics([...topics, { topicName: "", displayName: "", defaultSubscriptionStatus: "OPT_IN" }])
                }
                onRemoveButtonClick={({ detail }) =>
                  setTopics(topics.filter((_, idx) => idx !== detail.itemIndex))
                }
                empty="No topics configured."
                definition={[
                  {
                    label: "Topic name",
                    control: (item, idx) => (
                      <Input
                        value={item.topicName}
                        placeholder="newsletter"
                        onChange={({ detail }) =>
                          setTopics(topics.map((t, i) => (i === idx ? { ...t, topicName: detail.value } : t)))
                        }
                      />
                    ),
                  },
                  {
                    label: "Display name",
                    control: (item, idx) => (
                      <Input
                        value={item.displayName}
                        placeholder="Newsletter"
                        onChange={({ detail }) =>
                          setTopics(topics.map((t, i) => (i === idx ? { ...t, displayName: detail.value } : t)))
                        }
                      />
                    ),
                  },
                  {
                    label: "Default status",
                    control: (item, idx) => (
                      <Select
                        selectedOption={{
                          value: item.defaultSubscriptionStatus,
                          label: item.defaultSubscriptionStatus,
                        }}
                        options={[
                          { value: "OPT_IN", label: "OPT_IN" },
                          { value: "OPT_OUT", label: "OPT_OUT" },
                        ]}
                        onChange={({ detail }) =>
                          setTopics(
                            topics.map((t, i) =>
                              i === idx
                                ? {
                                    ...t,
                                    defaultSubscriptionStatus:
                                      detail.selectedOption.value === "OPT_OUT" ? "OPT_OUT" : "OPT_IN",
                                  }
                                : t,
                            ),
                          )
                        }
                      />
                    ),
                  },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {addContactOpen && activeList && (
        <FormModal
          title={`Add contact to ${activeList.name}`}
          submitLabel="Add contact"
          problem={contactProblem}
          onDismiss={() => setAddContactOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/ses/contact-lists", {
                  method: "POST",
                  body: JSON.stringify({
                    kind: "create-contact",
                    listName: activeList.name,
                    emailAddress: contactEmail,
                    unsubscribeAll,
                    topicPreferences: topicPrefs,
                  }),
                }),
              `Added ${contactEmail.trim()} to ${activeList.name}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setAddContactOpen(false);
              refreshSes();
              void mutateContacts();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Email address">
              <Input
                value={contactEmail}
                placeholder="subscriber@example.com"
                onChange={({ detail }) => setContactEmail(detail.value)}
              />
            </FormField>
            <Checkbox checked={unsubscribeAll} onChange={({ detail }) => setUnsubscribeAll(detail.checked)}>
              Unsubscribe from all topics
            </Checkbox>
            {topicPrefs.length > 0 && !unsubscribeAll && (
              <SpaceBetween size="xs">
                {topicPrefs.map((pref, idx) => (
                  <FormField key={pref.topicName} label={`Topic: ${pref.topicName}`}>
                    <Select
                      selectedOption={{ value: pref.subscriptionStatus, label: pref.subscriptionStatus }}
                      options={[
                        { value: "OPT_IN", label: "OPT_IN" },
                        { value: "OPT_OUT", label: "OPT_OUT" },
                      ]}
                      onChange={({ detail }) =>
                        setTopicPrefs(
                          topicPrefs.map((p, i) =>
                            i === idx
                              ? {
                                  ...p,
                                  subscriptionStatus: detail.selectedOption.value === "OPT_OUT" ? "OPT_OUT" : "OPT_IN",
                                }
                              : p,
                          ),
                        )
                      }
                    />
                  </FormField>
                ))}
              </SpaceBetween>
            )}
          </SpaceBetween>
        </FormModal>
      )}

      {confirmDeleteList && activeList && (
        <ConfirmModal
          visible
          title="Delete contact list"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDeleteList(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ses/contact-lists?name=${encodeURIComponent(activeList.name)}`, { method: "DELETE" }),
              `Deleted contact list ${activeList.name}.`,
            );
            if (res.ok) {
              setSelectedList([]);
              setSelectedContact([]);
              setConfirmDeleteList(false);
              refreshSes();
              void mutateLists();
            }
          }}
        >
          Delete contact list <b>{activeList.name}</b> and all of its contacts?
        </ConfirmModal>
      )}

      {confirmDeleteContact && activeList && activeContact && (
        <ConfirmModal
          visible
          title="Delete contact"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDeleteContact(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(
                  `/api/ses/contact-lists?name=${encodeURIComponent(activeList.name)}&email=${encodeURIComponent(activeContact.emailAddress)}`,
                  { method: "DELETE" },
                ),
              `Removed ${activeContact.emailAddress} from ${activeList.name}.`,
            );
            if (res.ok) {
              setSelectedContact([]);
              setConfirmDeleteContact(false);
              refreshSes();
              void mutateContacts();
            }
          }}
        >
          Remove contact <b>{activeContact.emailAddress}</b> from <b>{activeList.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
