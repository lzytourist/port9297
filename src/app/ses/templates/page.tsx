"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { refreshSes, sesCrumbs } from "@/components/ses";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  STARTER_EMAIL_TEMPLATES,
  templateFormError,
  type EmailTemplateItem,
} from "@/lib/ses";

export default function SesTemplatesPage() {
  useBreadcrumbs(sesCrumbs({ text: "Email templates", href: "/ses/templates" }));
  const run = useAction();

  const { data: templates = [], isLoading, mutate } = useApi<EmailTemplateItem[]>("/api/ses/templates");
  const [selected, setSelected] = useState<EmailTemplateItem[]>([]);

  // Create / Edit modal state
  const [editorMode, setEditorMode] = useState<"create" | "edit" | null>(null);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [html, setHtml] = useState("");
  const [text, setText] = useState("");

  // Test render modal state
  const [renderTarget, setRenderTarget] = useState<EmailTemplateItem | null>(null);
  const [renderData, setRenderData] = useState("{}");
  const [renderedMime, setRenderedMime] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(templates, {
    filtering: {
      filteringFunction: (t, q) =>
        t.name.toLowerCase().includes(q.toLowerCase()) || t.subject.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];

  const openCreate = () => {
    setName("");
    setSubject("");
    setHtml("");
    setText("");
    setEditorMode("create");
  };

  const openEdit = () => {
    if (!active) return;
    setName(active.name);
    setSubject(active.subject);
    setHtml(active.html);
    setText(active.text);
    setEditorMode("edit");
  };

  const openRender = () => {
    if (!active) return;
    const starter = STARTER_EMAIL_TEMPLATES.find((s) => s.name === active.name);
    setRenderTarget(active);
    setRenderData(starter?.sampleData ?? '{\n  "name": "Ada"\n}');
    setRenderedMime(null);
    setRenderError(null);
  };

  const runRender = async () => {
    if (!renderTarget) return;
    setRenderError(null);
    setRendering(true);
    try {
      const res = await api<{ renderedTemplate: string }>("/api/ses/templates", {
        method: "POST",
        body: JSON.stringify({ kind: "render", name: renderTarget.name, templateData: renderData }),
      });
      setRenderedMime(res.renderedTemplate);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : "Failed to render template.");
    } finally {
      setRendering(false);
    }
  };

  const formProblem = templateFormError({ name, subject, html, text });

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="name"
        header={
          <Header
            variant="h1"
            counter={`(${templates.length})`}
            description="Reusable Handlebars-style email templates with live MIME rendering via TestRenderEmailTemplate."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={openRender}>
                  Test render
                </Button>
                <Button disabled={!active} onClick={openEdit}>
                  Edit
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create template
                </Button>
              </SpaceBetween>
            }
          >
            Email templates
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find templates"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No email templates</b>
            <Box variant="p" color="text-body-secondary">
              Create a template with {"{{variable}}"} placeholders and preview its rendered MIME output.
            </Box>
            <Button onClick={openCreate}>Create template</Button>
          </Box>
        }
        columnDefinitions={[
          { id: "name", header: "Template name", cell: (t) => <b>{t.name}</b> },
          { id: "subject", header: "Subject", cell: (t) => t.subject || "-" },
          {
            id: "parts",
            header: "Body parts",
            cell: (t) => [t.html ? "HTML" : null, t.text ? "Text" : null].filter(Boolean).join(", ") || "-",
          },
          {
            id: "createdAt",
            header: "Created",
            cell: (t) => (t.createdAt ? formatDate(t.createdAt) : "-"),
          },
        ]}
      />

      {editorMode && (
        <FormModal
          title={editorMode === "create" ? "Create email template" : `Edit template: ${name}`}
          submitLabel={editorMode === "create" ? "Create template" : "Save changes"}
          size="large"
          problem={formProblem}
          onDismiss={() => setEditorMode(null)}
          onSubmit={async (runModal) => {
            const isCreate = editorMode === "create";
            const res = await runModal(
              () =>
                api("/api/ses/templates", {
                  method: isCreate ? "POST" : "PATCH",
                  body: JSON.stringify({
                    ...(isCreate ? { kind: "create" } : {}),
                    name,
                    subject,
                    html,
                    text,
                  }),
                }),
              isCreate ? `Created email template ${name.trim()}.` : `Updated email template ${name}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setEditorMode(null);
              refreshSes();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            {editorMode === "create" && (
              <FormField label="Starter templates" description="Load an example with {{variable}} placeholders.">
                <SpaceBetween direction="horizontal" size="xs">
                  {STARTER_EMAIL_TEMPLATES.map((starter) => (
                    <Button
                      key={starter.id}
                      onClick={() => {
                        setName(starter.name);
                        setSubject(starter.subject);
                        setHtml(starter.html);
                        setText(starter.text);
                      }}
                    >
                      Load: {starter.label}
                    </Button>
                  ))}
                </SpaceBetween>
              </FormField>
            )}

            <FormField label="Template name" constraintText="1–64 characters: letters, numbers, hyphens, underscores.">
              <Input
                value={name}
                disabled={editorMode === "edit"}
                placeholder="welcome-user"
                onChange={({ detail }) => setName(detail.value)}
              />
            </FormField>

            <FormField label="Subject">
              <Input
                value={subject}
                placeholder="Welcome to {{appName}}, {{name}}!"
                onChange={({ detail }) => setSubject(detail.value)}
              />
            </FormField>

            <FormField label="HTML body">
              <Textarea rows={6} value={html} onChange={({ detail }) => setHtml(detail.value)} />
            </FormField>

            <FormField label="Plain-text body">
              <Textarea rows={4} value={text} onChange={({ detail }) => setText(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {renderTarget && (
        <Modal
          visible
          size="large"
          onDismiss={() => setRenderTarget(null)}
          header={`Test render template: ${renderTarget.name}`}
          footer={
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="link" onClick={() => setRenderTarget(null)}>
                  Close
                </Button>
                <Button variant="primary" loading={rendering} onClick={() => void runRender()}>
                  Render template
                </Button>
              </SpaceBetween>
            </Box>
          }
        >
          <SpaceBetween size="m">
            <FormField
              label="Template data (JSON)"
              description="JSON key-value pairs substituted into {{variables}} by TestRenderEmailTemplate."
            >
              <Textarea rows={5} value={renderData} onChange={({ detail }) => setRenderData(detail.value)} />
            </FormField>

            {renderError && <Alert type="error">{renderError}</Alert>}

            {renderedMime !== null && (
              <Container header={<Header variant="h3">Rendered MIME output</Header>}>
                <Box variant="code">
                  <pre
                    style={{
                      margin: 0,
                      maxHeight: 340,
                      overflow: "auto",
                      whiteSpace: "pre-wrap",
                      fontSize: 12,
                    }}
                  >
                    {renderedMime}
                  </pre>
                </Box>
              </Container>
            )}
          </SpaceBetween>
        </Modal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete email template"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ses/templates?name=${encodeURIComponent(active.name)}`, { method: "DELETE" }),
              `Deleted email template ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshSes();
              void mutate();
            }
          }}
        >
          Delete email template <b>{active.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
