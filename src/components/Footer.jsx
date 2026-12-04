function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="site-footer" aria-label="Site footer">
      <div className="site-footer-inner">
        <p className="site-footer-brand">A Leah Blue Living Product</p>
        <p className="site-footer-copyright">
          &copy; {currentYear} Leah Blue Living. All rights reserved.
        </p>
      </div>
    </footer>
  );
}

export default Footer;
