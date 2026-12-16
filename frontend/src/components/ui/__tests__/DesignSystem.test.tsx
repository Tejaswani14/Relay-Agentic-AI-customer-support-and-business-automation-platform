import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Button,
  ChatComposer,
  ChatMessage,
  Checkbox,
  ConfirmDialog,
  DataTable,
  KpiCard,
  ModalDialog,
  Pagination,
  PasswordInput,
  RadioGroup,
  SearchField,
  StatusBadge,
  Tabs,
  TextInput,
  ToastProvider,
  TooltipProvider,
  useToast,
} from "../index";

function DialogHarness() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("idle");

  return (
    <div>
      <Button onClick={() => setOpen(true)}>Open ticket preview</Button>
      <p data-testid="status">{status}</p>
      <ModalDialog
        open={open}
        onOpenChange={setOpen}
        title="Confirm support ticket"
        footer={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setOpen(false);
                setStatus("cancelled");
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setOpen(false);
                setStatus("confirmed");
              }}
            >
              Confirm
            </Button>
          </>
        }
      >
        <p>Preview body</p>
      </ModalDialog>
    </div>
  );
}

describe("Relay Design System", () => {
  it("allows a keyboard user to open, cancel, and reopen a dialog with focus restored", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <DialogHarness />
      </TooltipProvider>
    );

    const trigger = screen.getByRole("button", { name: "Open ticket preview" });
    trigger.focus();
    expect(trigger).toHaveFocus();

    // Open via keyboard Enter
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Confirm support ticket" })).toBeInTheDocument();

    // Cancel via keyboard activation
    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    cancelBtn.focus();
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("status")).toHaveTextContent("cancelled");
    expect(trigger).toHaveFocus();

    // Reopen via keyboard Space
    await user.keyboard(" ");
    expect(screen.getByRole("dialog", { name: "Confirm support ticket" })).toBeInTheDocument();

    // Escape closes without confirming
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it("focuses Cancel first on destructive ConfirmDialog", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    function DestructiveHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button variant="destructive" onClick={() => setOpen(true)}>
            Retire
          </Button>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Retire document?"
            description="Retired versions stop serving new replies."
            confirmLabel="Retire version"
            tone="destructive"
            onConfirm={onConfirm}
          />
        </>
      );
    }

    render(<DestructiveHarness />);
    await user.click(screen.getByRole("button", { name: "Retire" }));
    const cancelButton = screen.getByRole("button", { name: "Cancel" });
    expect(cancelButton).toHaveFocus();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("disables duplicate button clicks while loading", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading loadingLabel="Creating ticket…" onClick={onClick}>
        Confirm
      </Button>
    );

    const btn = screen.getByRole("button", { name: /Creating ticket/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
    await user.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("supports password visibility toggle, input error binding, and search clear", async () => {
    const user = userEvent.setup();
    function FormHarness() {
      const [search, setSearch] = useState("ORD-1042");
      const [checked, setChecked] = useState(false);
      const [mode, setMode] = useState("lite");
      return (
        <div>
          <TextInput label="Order ID" defaultValue="BAD" error="Must start with ORD-" />
          <PasswordInput label="Password" defaultValue="secret123" />
          <SearchField label="Search cases" value={search} onChange={setSearch} />
          <Checkbox label="Confirm facts" checked={checked} onCheckedChange={setChecked} />
          <RadioGroup
            label="Mode"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: "lite", label: "Lite" },
              { value: "local_ai", label: "Local AI" },
            ]}
          />
        </div>
      );
    }

    render(<FormHarness />);

    const orderInput = screen.getByLabelText("Order ID");
    expect(orderInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Must start with ORD-");

    const pwInput = screen.getByLabelText("Password");
    expect(pwInput).toHaveAttribute("type", "password");
    const toggle = screen.getByRole("button", { name: "Show password" });
    await user.click(toggle);
    expect(pwInput).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    const searchInput = screen.getByLabelText("Search cases");
    expect(searchInput).toHaveValue("ORD-1042");
    await user.click(screen.getByRole("button", { name: "Clear search cases" }));
    expect(searchInput).toHaveValue("");

    const checkbox = screen.getByRole("checkbox", { name: "Confirm facts" });
    await user.click(checkbox);
    expect(checkbox).toHaveAttribute("aria-checked", "true");

    const localAiRadio = screen.getByRole("radio", { name: "Local AI" });
    await user.click(localAiRadio);
    expect(localAiRadio).toHaveAttribute("aria-checked", "true");
  });

  it("renders KPI 'No data' for null values and filters/paginates DataTable", async () => {
    const user = userEvent.setup();
    function TableHarness() {
      const [tab, setTab] = useState("ALL");
      const [page, setPage] = useState(1);
      const rows =
        tab === "EMPTY"
          ? []
          : [
            { id: "T1", status: "OPEN" },
            { id: "T2", status: "RESOLVED" },
          ];
      return (
        <div>
          <KpiCard label="Helpful rate" value={null} denominatorLabel="0 / 0 ratings" />
          <Tabs
            label="Status"
            activeId={tab}
            onChange={setTab}
            tabs={[
              { id: "ALL", label: "All", count: 2 },
              { id: "EMPTY", label: "Empty", count: 0 },
            ]}
          />
          <DataTable
            caption="Cases"
            rows={rows}
            getRowKey={(r) => r.id}
            emptyTitle="No matching cases"
            emptyDescription="No rows in this filter."
            columns={[
              { key: "id", header: "ID", render: (r) => r.id },
              {
                key: "status",
                header: "Status",
                render: (r) => <StatusBadge tone="waiting">{r.status}</StatusBadge>,
              },
            ]}
          />
          <Pagination page={page} pageSize={1} totalItems={2} onPageChange={setPage} />
        </div>
      );
    }

    render(<TableHarness />);
    expect(screen.getByText("No data")).toBeInTheDocument();
    expect(screen.getByText("T1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Empty/i }));
    expect(screen.getByText("No matching cases")).toBeInTheDocument();
  });

  it("handles chat composer Enter vs Shift+Enter and citation clicks", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onSelectCitation = vi.fn();

    function ChatHarness() {
      const [text, setText] = useState("");
      return (
        <div>
          <ChatMessage
            senderRole="assistant"
            text="Check the delivery location."
            timestamp="10:02 UTC"
            citations={[
              {
                id: "dh-3",
                label: "Delivery Help §3",
                document: "Delivery Help",
                version: 1,
                section: "3",
                excerpt: "Check the delivery location.",
              },
            ]}
            onSelectCitation={onSelectCitation}
          />
          <ChatComposer
            value={text}
            onChange={setText}
            onSubmit={() => {
              onSubmit(text);
              setText("");
            }}
          />
        </div>
      );
    }

    render(
      <TooltipProvider>
        <ChatHarness />
      </TooltipProvider>
    );
    await user.click(screen.getByRole("button", { name: "Delivery Help §3" }));
    expect(onSelectCitation).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText("Message input");
    await user.type(input, "Line 1{Shift>}{Enter}{/Shift}Line 2");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(input).toHaveValue("Line 1\nLine 2");

    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("Line 1\nLine 2");
  });

  it("displays and dismisses live-region toast notifications", async () => {
    const user = userEvent.setup();
    function ToastHarness() {
      const { pushToast } = useToast();
      return (
        <Button onClick={() => pushToast({ tone: "success", title: "Saved draft" })}>
          Show toast
        </Button>
      );
    }

    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>
    );

    await user.click(screen.getByRole("button", { name: "Show toast" }));
    expect(screen.getByText("Saved draft")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByText("Saved draft")).not.toBeInTheDocument();
  });
});
