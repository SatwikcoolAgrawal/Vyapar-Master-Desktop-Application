# Assistant

[README](../README.md)

The assistant is built in. Open **Assistant** and download its two models once (2.90 GB). After that it works without internet, and your questions and ledger data stay on your computer. You do not need an account, an API key or any other program. It uses up to 4 GB of memory while it answers, and frees most of it after 5 minutes without a question.

Ask in English or in Hindi written in English letters, for example "Who owes me the most?" or "Pichle mahine kitna becha?".

The model only works out what you are asking. The app then looks it up and writes the answer, so every name and amount comes from your ledger. The model can still misread a question, so each answer says what it is about, for example "Sales, 01 Dec 2026 to 29 Dec 2026".

It also prepares work for you:

| Type | What you get |
| --- | --- |
| "Sold 2 cement at 400 and 5 rods at 90 to Ram" | a bill, with GST and the total. A new party or product is added with it. |
| "Ram ne 5000 diye" | a payment, set against the oldest unpaid bills first |
| "Remind Ram" | the WhatsApp reminder, ready to send |
| "Bill 7 ka pdf" | the bill, with a button to save the PDF |
| "How do I take a backup?" | the steps, and a button that opens the page |

The assistant shows a card with what it understood. Nothing is saved or sent until you click. Check the name, the products and the total first, because the model can misread a sentence. It cannot change or delete a bill.

The model is [Qwen3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B) by Alibaba, in the [smaller version by Unsloth](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF). Its Apache 2.0 licence allows business use free of charge. It runs on [llama.cpp](https://github.com/ggml-org/llama.cpp), which is part of the installer.

## It learns from you

The assistant gets used to your way of working. Everything it learns is kept in your ledger file, on your computer.

- **Your requests**: when you save a card, it remembers what you wrote and what you saved. If an answer is wrong, click **Not right** and say it in other words.
- **Names**: when you pick a party or product for a word such as "sariya", that word means it next time. The card says so.
- **WhatsApp messages**: if you change a message before you send it, the next one of that kind has a **Use my last wording** button. It fills in the new name and amounts. Read the message before you send it.
- **Last rate**: a card says when this party last paid another rate for a product.

The second model, [EmbeddingGemma 2](https://huggingface.co/ggml-org/embeddinggemma-2-GGUF) (310 MB, Apache 2.0), finds earlier requests by meaning. The search runs inside the ledger with [SQLite-Vector](https://github.com/sqliteai/sqlite-vector) (Apache 2.0). Learning adds about a second to each question and 0.5 GB of memory. A card still needs your click, so check it as before.

Open **Settings** and look for **What the assistant has learnt** to see it, delete a line, forget everything, or turn learning off. Earlier requests are never sent to another AI server, and the files for Excel, Tally and other programs do not contain them.

## Use another server

In **Settings**, choose **Another server** to use any server that has an OpenAI-compatible API and supports structured output (`response_format` with a JSON schema). For example, with [Ollama](https://ollama.com):

1. Run `ollama pull qwen3.5:4b`.
2. Enter `http://localhost:11434/v1` as the address and `qwen3.5:4b` as the model, save, and click **Test connection**.

Your questions, with the names you type in them, then go to the server you enter. Your ledger does not.
