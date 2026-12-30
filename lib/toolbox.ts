import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  CloudCog,
  Code,
  Container,
  Database,
  Gauge,
  GitBranch,
  LineChart,
  Lock,
  PencilRuler,
  Server,
  Shield,
  Terminal,
  Webhook,
  Workflow,
} from 'lucide-react';

export type ToolboxCategory =
  | 'cicd'
  | 'cloud'
  | 'containers'
  | 'monitoring'
  | 'infrastructure'
  | 'security'
  | 'database'
  | 'developer';

export interface ToolboxTool {
  name: string;
  description: string;
  href: string;
  category: ToolboxCategory;
  icon: LucideIcon;
  tags: string[];
  isAffiliate?: boolean;
  isPremium?: boolean;
  isPopular?: boolean;
  isNew?: boolean;
}

export const TOOLBOX_CATEGORIES: { id: ToolboxCategory; label: string }[] = [
  { id: 'cicd', label: 'CI/CD' },
  { id: 'cloud', label: 'Cloud' },
  { id: 'containers', label: 'Containers' },
  { id: 'monitoring', label: 'Monitoring' },
  { id: 'infrastructure', label: 'Infrastructure' },
  { id: 'security', label: 'Security' },
  { id: 'database', label: 'Database' },
  { id: 'developer', label: 'Developer' },
];

// External links: the components keep target="_blank" rel="noopener noreferrer"
// on every one, affiliate links included.
export const TOOLBOX: ToolboxTool[] = [
  {
    name: 'DigitalOcean',
    description: 'Cloud infrastructure provider offering scalable compute and storage solutions.',
    href: 'https://m.do.co/c/2a9bba940f39',
    category: 'cloud',
    icon: CloudCog,
    isPopular: true,
    isAffiliate: true,
    tags: ['Cloud Provider', 'SaaS'],
  },
  {
    name: 'Acronis',
    description:
      'Cyber protection solution providing backup, disaster recovery, and ransomware protection for hybrid cloud environments.',
    href: 'https://www.acronis.com/',
    category: 'security',
    icon: Shield,
    isAffiliate: true,
    tags: ['Backup', 'Disaster Recovery', 'Cyber Protection'],
  },
  {
    name: 'Terraform',
    description: 'Infrastructure as code tool for provisioning and managing cloud infrastructure.',
    href: 'https://www.terraform.io/',
    category: 'infrastructure',
    icon: Server,
    isPopular: true,
    tags: ['IaC', 'Open Source'],
  },
  {
    name: 'Docker',
    description: 'Platform for building, shipping, and running applications in containers.',
    href: 'https://www.docker.com/',
    category: 'containers',
    icon: Container,
    isPopular: true,
    tags: ['Containers', 'Essential'],
  },
  {
    name: 'Kubernetes',
    description:
      'Container orchestration platform for automating deployment, scaling, and management.',
    href: 'https://kubernetes.io/',
    category: 'containers',
    icon: Container,
    isPopular: true,
    tags: ['Orchestration', 'Enterprise'],
  },
  {
    name: 'AWS',
    description:
      'Comprehensive cloud platform offering over 200 services from data centers globally.',
    href: 'https://aws.amazon.com/',
    category: 'cloud',
    icon: CloudCog,
    isAffiliate: true,
    tags: ['Cloud Provider', 'Enterprise'],
  },
  {
    name: 'Azure',
    description:
      "Microsoft's cloud computing service for building, testing, deploying, and managing applications.",
    href: 'https://azure.microsoft.com/',
    category: 'cloud',
    icon: CloudCog,
    isAffiliate: true,
    tags: ['Cloud Provider', 'Enterprise'],
  },
  {
    name: 'Google Cloud',
    description: 'Suite of cloud computing services running on the same infrastructure as Google.',
    href: 'https://cloud.google.com/',
    category: 'cloud',
    icon: CloudCog,
    tags: ['Cloud Provider'],
  },
  {
    name: 'GitHub Actions',
    description: 'CI/CD platform integrated with GitHub repositories for automating workflows.',
    href: 'https://github.com/features/actions',
    category: 'cicd',
    icon: Workflow,
    isPopular: true,
    tags: ['CI/CD', 'Git Integration'],
  },
  {
    name: 'Jenkins',
    description: 'Open-source automation server for building, testing, and deploying code.',
    href: 'https://www.jenkins.io/',
    category: 'cicd',
    icon: Workflow,
    tags: ['CI/CD', 'Open Source'],
  },
  {
    name: 'CircleCI',
    description: 'Cloud-native CI/CD platform designed for speed, security, and scalability.',
    href: 'https://circleci.com/',
    category: 'cicd',
    icon: Workflow,
    isAffiliate: true,
    tags: ['CI/CD', 'SaaS'],
  },
  {
    name: 'GitLab CI',
    description: 'Integrated CI/CD within GitLab for building, testing, and deploying code.',
    href: 'https://about.gitlab.com/stages-devops-lifecycle/continuous-integration/',
    category: 'cicd',
    icon: Workflow,
    tags: ['CI/CD', 'Git Integration'],
  },
  {
    name: 'Prometheus',
    description:
      'Open-source monitoring and alerting toolkit designed for reliability and scalability.',
    href: 'https://prometheus.io/',
    category: 'monitoring',
    icon: Activity,
    isPopular: true,
    tags: ['Monitoring', 'Open Source'],
  },
  {
    name: 'Grafana',
    description: 'Multi-platform analytics and interactive visualization web application.',
    href: 'https://grafana.com/',
    category: 'monitoring',
    icon: LineChart,
    isPopular: true,
    tags: ['Visualization', 'Dashboard'],
  },
  {
    name: 'Datadog',
    description:
      'Monitoring service for cloud-scale applications, providing observability of servers, databases, tools, and services.',
    href: 'https://www.datadoghq.com/',
    category: 'monitoring',
    icon: Gauge,
    isPremium: true,
    tags: ['Monitoring', 'APM', 'SaaS'],
  },
  {
    name: 'New Relic',
    description: 'Observability platform that helps identify and solve software problems.',
    href: 'https://newrelic.com/',
    category: 'monitoring',
    icon: Activity,
    isPremium: true,
    tags: ['APM', 'SaaS'],
  },
  {
    name: 'Ansible',
    description:
      'Automation tool for configuration management, application deployment, and task automation.',
    href: 'https://www.ansible.com/',
    category: 'infrastructure',
    icon: Terminal,
    tags: ['Configuration Management', 'Automation'],
  },
  {
    name: 'Puppet',
    description: 'Configuration management tool for automating infrastructure operations.',
    href: 'https://puppet.com/',
    category: 'infrastructure',
    icon: PencilRuler,
    tags: ['Configuration Management'],
  },
  {
    name: 'HashiCorp Vault',
    description: 'Tool for securely accessing secrets like API keys, passwords, and certificates.',
    href: 'https://www.vaultproject.io/',
    category: 'security',
    icon: Lock,
    isPopular: true,
    tags: ['Secrets Management', 'Security'],
  },
  {
    name: 'SonarQube',
    description:
      'Continuous inspection of code quality to detect bugs, vulnerabilities, and code smells.',
    href: 'https://www.sonarqube.org/',
    category: 'security',
    icon: Shield,
    tags: ['Code Analysis', 'Security'],
  },
  {
    name: 'MongoDB',
    description: 'Document-oriented NoSQL database used for high volume data storage.',
    href: 'https://www.mongodb.com/',
    category: 'database',
    icon: Database,
    tags: ['NoSQL', 'Document DB'],
  },
  {
    name: 'PostgreSQL',
    description: 'Powerful, open source object-relational database system.',
    href: 'https://www.postgresql.org/',
    category: 'database',
    icon: Database,
    tags: ['SQL', 'Open Source'],
  },
  {
    name: 'VS Code',
    description:
      'Lightweight but powerful source code editor with support for development operations.',
    href: 'https://code.visualstudio.com/',
    category: 'developer',
    icon: Code,
    isPopular: true,
    tags: ['Editor', 'Free'],
  },
  {
    name: 'Postman',
    description: 'API platform for building and using APIs, including automated testing.',
    href: 'https://www.postman.com/',
    category: 'developer',
    icon: Webhook,
    tags: ['API Testing', 'Developer Tool'],
  },
  {
    name: 'Git',
    description: 'Distributed version control system for tracking changes in source code.',
    href: 'https://git-scm.com/',
    category: 'developer',
    icon: GitBranch,
    tags: ['Version Control', 'Essential'],
  },
  {
    name: 'Pulumi',
    description: 'Modern infrastructure as code platform using familiar programming languages.',
    href: 'https://www.pulumi.com/',
    category: 'infrastructure',
    icon: Server,
    isNew: true,
    tags: ['IaC', 'Cloud Native'],
  },
  {
    name: 'OpenChoreo',
    description:
      'Open-source Internal Developer Platform (IDP) for building cloud-native applications, with golden-path templates, environment promotion, and built-in observability. CNCF Sandbox project.',
    href: 'https://github.com/openchoreo/openchoreo',
    category: 'developer',
    icon: Workflow,
    isNew: true,
    tags: ['IDP', 'CNCF Sandbox', 'Open Source'],
  },
  {
    name: 'Snyk',
    description:
      'Developer security platform to find and fix vulnerabilities in code, containers, and dependencies.',
    href: 'https://snyk.io/',
    category: 'security',
    icon: Shield,
    isNew: true,
    tags: ['Security', 'Vulnerability Scanning'],
  },
  {
    name: 'FinOps Beacon',
    description:
      'Assign Azure cost recommendations to owners and compare billed costs after a change. Try a sample without signing in. Plans from $49/month after a 14-day trial.',
    href: 'https://finopsbeacon.com/azure',
    category: 'cloud',
    icon: CloudCog,
    tags: ['Azure', 'FinOps', 'Paid SaaS'],
  },
];
