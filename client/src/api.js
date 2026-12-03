import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  timeout: 5000,
  withCredentials: true,
  headers: {
    Accept: "application/json",
  },
});

let csrfToken = null;
let csrfRequest = null;

api.interceptors.request.use((config) => {
  if (csrfToken && !["get", "head", "options"].includes(config.method?.toLowerCase())) {
    config.headers.set("X-CSRF-Token", csrfToken);
  }
  return config;
});

export async function getCsrfToken() {
  if (csrfToken) return csrfToken;
  if (!csrfRequest) {
    csrfRequest = api
      .get("/auth/csrf")
      .then((response) => {
        csrfToken = response.data.csrfToken;
        return csrfToken;
      })
      .finally(() => {
        csrfRequest = null;
      });
  }
  return csrfRequest;
}

export async function getCurrentUser() {
  const response = await api.get("/auth/me");
  return response.data.user;
}

export async function login(credentials, flow) {
  const endpoint = flow === "student"
    ? "/auth/student-login"
    : flow === "admin"
      ? "/auth/admin-login"
      : flow === "institutional"
        ? "/auth/institution-login"
        : "/auth/login";
  const response = await api.post(endpoint, credentials);
  return response.data.user;
}

export async function logout() {
  await api.post("/auth/logout");
}

export async function setInitialPassword(token, password) {
  const response = await api.post("/auth/password-reset", { token, password });
  return response.data;
}

export async function managementRequest(method, path, data, params) {
  const isRead = ["get", "head"].includes(method.toLowerCase());
  const response = await api.request({
    method,
    url: path,
    ...(isRead ? { params: data } : { data, params }),
  });
  return response.data;
}

export async function getHealth() {
  try {
    const response = await api.get("/health");
    return response.data;
  } catch (error) {
    if (error.response?.data) {
      return error.response.data;
    }

    throw error;
  }
}
