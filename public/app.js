const conversation = document.querySelector("#conversation");
const welcome = document.querySelector("#welcome");
const form = document.querySelector("#chat-form");
const input = document.querySelector("#question");
const sendButton = document.querySelector("#send-button");
const chatScroll = document.querySelector("#chat-scroll");
const healthLabel = document.querySelector("#health-label");
const healthIndicator = healthLabel.closest(".connection");
const history = [];

function addMessage(role, text, className = "") {
  const message = document.createElement("article");
  message.className = `message ${role} ${className}`.trim();
  if (role === "assistant") {
    const avatar = document.createElement("span");
    avatar.className = "message-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "D";
    message.append(avatar);
  }
  const content = document.createElement("div");
  content.className = "message-content";
  content.textContent = text;
  message.append(content);
  conversation.append(message);
  chatScroll.scrollTop = chatScroll.scrollHeight;
  return message;
}

async function checkConnection() {
  try {
    const response = await fetch("/api/health");
    if (!response.ok) throw new Error("Server unavailable");
    healthLabel.textContent = "Connected";
    healthIndicator.classList.remove("offline");
  } catch {
    healthLabel.textContent = "Server unavailable";
    healthIndicator.classList.add("offline");
  }
}

async function sendQuestion(question) {
  if (!question || sendButton.disabled) return;
  welcome.hidden = true;
  history.push({ role: "user", content: question });
  addMessage("user", question);
  const typing = addMessage("assistant", "Checking your dairy records…", "typing");
  input.value = "";
  input.style.height = "auto";
  sendButton.disabled = true;
  input.disabled = true;

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history.slice(-20) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The assistant could not answer.");
    history.push({ role: "assistant", content: result.answer });
    typing.querySelector(".message-content").textContent = result.answer;
    typing.classList.remove("typing");
  } catch (error) {
    history.pop();
    typing.querySelector(".message-content").textContent = error.message;
    typing.classList.remove("typing");
    typing.classList.add("error");
  } finally {
    sendButton.disabled = false;
    input.disabled = false;
    input.focus();
    chatScroll.scrollTop = chatScroll.scrollHeight;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void sendQuestion(input.value.trim());
});

input.addEventListener("input", () => {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 150)}px`;
});

document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => void sendQuestion(button.textContent.trim().replace(/^[↘◉⇄▤]\s*/, "")));
});

void checkConnection();
