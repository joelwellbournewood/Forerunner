# Topic of each top-level describe of the old real-daemon file (index in file order).
T = {}
def put(topic, *idx):
    for i in idx:
        assert i not in T, (i, T[i], topic)
        T[i] = topic

# The first block (the read contract and the basic routes), settings, projects, the agent.
put("core", 0, 6, 17, 66, 119, 127, 143, 144)
# Start, stop, Stop all, Continue, Quit, the session page and the Sessions list.
put("sessions", 1, 2, 3, 5, 26, 27, 28, 30, 31, 32, 33, 64, 68, 69, 77, 78, 84, 85, 86, 98, 101,
    111, 123, 148, 160, 185, 188, 196, 204, 217, 218, 222, 224, 225, 229)
# Tasks, checks, reviews, the cards for a failed task, the plan card, tasks for the person.
put("tasks", 4, 7, 8, 9, 10, 11, 12, 13, 14, 18, 20, 24, 56, 60, 61, 65, 74, 81, 88, 90, 97, 100,
    149, 161, 169, 181, 182, 199, 200)
# Repositories, pull requests, Merge, Take this work out, working together, GitHub reads.
put("github", 21, 29, 36, 40, 41, 44, 45, 46, 47, 51, 52, 58, 59, 63, 70, 75, 80, 95, 96, 103, 104,
    105, 106, 107, 108, 109, 110, 113, 114, 118, 120, 121, 122, 124, 125, 150, 151, 156, 162, 163,
    164, 167, 173, 179, 184, 190, 192, 205, 206, 207, 209, 219, 220, 230)
# Budgets, caps, estimates, the start check's money, CHF.
put("money", 19, 37, 38, 42, 48, 71, 72, 82, 92, 112, 128, 132, 133, 134, 135, 136, 137, 157, 158,
    159, 166, 168, 170, 174, 175, 180, 186, 189, 191, 193, 194, 195, 198, 201, 202, 210, 212, 213,
    214, 215, 216, 221, 223, 226, 227, 228)
# The Claude key, subscription and API key, credential limits, research on the web.
put("credentials", 15, 22, 25, 34, 35, 39, 43, 49, 50, 53, 83, 87, 89, 94)
# Chat, the conversation, the Inbox cards and answers.
put("chat", 16, 23, 55, 62, 73, 76, 79, 91, 93, 99, 102, 115, 116, 117, 146, 178, 183, 203, 208)
# Your other computers, another person's projects, refusals of what is not yours.
put("devices", 129, 130, 131, 138, 139, 140, 141, 142, 145, 147, 152, 153, 154, 155, 165, 171, 172,
    176, 187, 211)
# Sentences checked word for word across screens.
put("words", 54, 57, 67, 126, 177, 197)
put("skills", 231, 232, 233, 234, 235, 236, 237, 238)
