import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../../App";
import { ToastProvider, TooltipProvider } from "../../components/ui";
import { SupportAppProvider } from "../../services/ServiceContext";
import { mockShopperService } from "../../services/mockShopperService";

function renderApp(initialEntries: string[] = ["/login"]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          <SupportAppProvider overrideService={mockShopperService}>
            <MemoryRouter initialEntries={initialEntries}>
              <AppRoutes />
            </MemoryRouter>
          </SupportAppProvider>
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
  return { ...rendered, queryClient };
}

describe("Milestone 03 Shopper Prototype Flow", () => {
  beforeEach(async () => {
    await mockShopperService.signOut();
    await mockShopperService.resetPrototype();
    mockShopperService.setSimulateNextSendFailure(false);
    // jsdom lacks scrollIntoView
    Element.prototype.scrollIntoView = () => {};
  });

  it("completes the full 10-step C001 missing-parcel journey from login to My Tickets", async () => {
    const user = userEvent.setup();
    renderApp(["/login"]);

    // 1. Customer signs in
    await user.click(screen.getByRole("button", { name: /Shopper A \(C001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByRole("heading", { name: /Welcome back, Aarav/i });

    // 2. Customer asks where ORD-1042 is
    const composer = screen.getByLabelText("Message input");
    await user.type(composer, "Where is ORD-1042?{Enter}");

    // 3. Assistant displays delivered order details (without absent ETA or policy citation)
    const orderCard = await screen.findByTestId("order-card-ORD-1042", {}, { timeout: 4000 });
    expect(within(orderCard).getByText("Canvas Shoes")).toBeInTheDocument();
    expect(within(orderCard).getByText("₹1,499")).toBeInTheDocument();
    expect(screen.getAllByText("9 June 2026, 3:30 PM IST").length).toBeGreaterThan(0);
    expect(screen.queryByText("Estimated delivery")).not.toBeInTheDocument();
    expect(screen.getByText("No policy selected")).toBeInTheDocument();

    // Clicking New conversation goes to /help without adding an empty conversation to history
    await user.click(screen.getByRole("button", { name: "New conversation" }));
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i });
    expect(screen.queryByText("New support conversation")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Where is ORD-1042\?/i }));
    await screen.findByTestId("order-card-ORD-1042");

    // 4. Customer reports parcel was not received
    const activeComposer = screen.getByLabelText("Message input");
    await user.type(activeComposer, "It isn't here. I did not receive the parcel.{Enter}");

    // 5. Assistant displays Delivery Help §3 policy (in chat + Policy Evidence panel)
    const policyMatches = await screen.findAllByText(
      /check the delivery location and ask household members/i
    );
    expect(policyMatches.length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Delivery Help/).length).toBeGreaterThan(0);

    // 6. Customer requests human support
    await user.type(screen.getByLabelText("Message input"), "Get me a person{Enter}");

    // 7. Assistant prepares an editable ticket draft separating facts/statements/recommendations/confirmed/unknown; edit & save
    await screen.findByRole("heading", { name: "Support Ticket Draft" });
    expect(screen.getByText(/Verified database facts:/i)).toBeInTheDocument();
    expect(screen.getByText(/Customer statements:/i)).toBeInTheDocument();
    expect(screen.getByText(/Assistant recommendations:/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Confirmed completed actions:\s*None explicitly confirmed by customer\./i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Unknown information:/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit summary" }));
    const summaryField = screen.getByLabelText(/Issue summary/i);
    await user.clear(summaryField);
    await user.type(summaryField, "Checked front door and neighbours; ORD-1042 is missing.");
    await user.click(screen.getByRole("button", { name: "Save summary" }));

    await screen.findByText("Checked front door and neighbours; ORD-1042 is missing.");

    // 8. Customer confirms ticket via confirmation dialog
    await user.click(screen.getByRole("button", { name: "Confirm and create ticket" }));
    await screen.findByRole("dialog", { name: "Submit support ticket?" });
    await user.click(screen.getByRole("button", { name: "Confirm and submit" }));

    await screen.findByText(/Support ticket TCK-1001 submitted/i);

    // 9. Ticket appears in My Tickets with linked conversation history
    await user.click(screen.getByRole("link", { name: /View in My Tickets/i }));
    await screen.findByRole("heading", { name: "My Support Tickets" }, { timeout: 5000 });
    expect(screen.getAllByText(/TCK-1001/).length).toBeGreaterThan(0);

    // 10. Customer can view the ticket conversation
    expect(screen.getByText(/Checked front door and neighbours/i)).toBeInTheDocument();
  }, 25000);

  it("allows cancelling and restarting a missing-parcel draft without creating tickets", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderApp(["/login"]);

    await user.click(screen.getByRole("button", { name: /Shopper A \(C001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i });

    await user.type(screen.getByLabelText("Message input"), "Where is ORD-1042?{Enter}");
    await screen.findByTestId("order-card-ORD-1042");

    await user.click(screen.getByRole("button", { name: "Report an issue" }));
    await screen.findByRole("heading", { name: "Support Ticket Draft" });

    // Cancel draft -> zero tickets created
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findByText(/Draft cancelled\. No support ticket was created\./i);

    // Restart draft cleanly and allow background ShopperShell queries to settle inside waitFor
    await user.click(screen.getByRole("button", { name: "Talk to support" }));
    await screen.findByRole("heading", { name: "Support Ticket Draft" });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    const tickets = await mockShopperService.listTickets();
    expect(tickets).toHaveLength(0);
  }, 15000);

  it("prevents duplicate ticket creation on repeated confirmation key and enforces order isolation", async () => {
    await mockShopperService.signIn("shopper0002@example.com", "ShopNestDemo!2026");

    // C002 querying C001's ORD-1042 vs unknown ORD-9999 gets identical generic response
    const conv = await mockShopperService.createConversation();
    const resForeign = await mockShopperService.sendMessage(conv.id, {
      client_message_id: "u1",
      text: "Where is ORD-1042?",
    });
    const resUnknown = await mockShopperService.sendMessage(conv.id, {
      client_message_id: "u2",
      text: "Where is ORD-9999?",
    });
    expect(resForeign.messages[resForeign.messages.length - 1].text).toBe(
      resUnknown.messages[resUnknown.messages.length - 1].text
    );

    // Idempotent confirmation check
    const withDraft = await mockShopperService.requestSupportDraft(conv.id, {
      category: "missing parcel",
    });
    const draft = withDraft.draft!;
    const first = await mockShopperService.confirmDraft(draft.id, {
      version: draft.version,
      idempotency_key: "same-key-1",
    });
    const second = await mockShopperService.confirmDraft(draft.id, {
      version: draft.version,
      idempotency_key: "same-key-1",
    });
    expect(first.ticket.id).toBe(second.ticket.id);
    const allC002Tickets = await mockShopperService.listTickets();
    expect(allC002Tickets.filter((t) => t.id === first.ticket.id)).toHaveLength(1);
  });

  it("supports retrying a failed shopper message and submitting helpful feedback", async () => {
    const user = userEvent.setup();
    renderApp(["/login"]);

    await user.click(screen.getByRole("button", { name: /Shopper A \(C001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i });

    await user.type(screen.getByLabelText("Message input"), "Where is ORD-1042?{Enter}");
    await screen.findByTestId("order-card-ORD-1042");

    // Toggle feedback on assistant answer
    const yesBtn = screen.getByRole("button", { name: "Mark response helpful" });
    await user.click(yesBtn);
    await waitFor(() => expect(yesBtn).toHaveAttribute("aria-pressed", "true"));

    // Simulate network failure via Dev tools menu then retry
    await user.click(screen.getByRole("button", { name: /Dev tools/i }));
    await user.click(
      screen.getByRole("checkbox", { name: /Simulate network error on next shopper message/i })
    );
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.type(screen.getByLabelText("Message input"), "It isn't here{Enter}");
    await screen.findByText(/Message failed to send\./i);

    await user.click(screen.getByRole("button", { name: "Retry" }));
    const retriedMatches = await screen.findAllByText(
      /check the delivery location and ask household members/i
    );
    expect(retriedMatches.length).toBeGreaterThan(0);
  }, 15000);
});
